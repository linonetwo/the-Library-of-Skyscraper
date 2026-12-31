use serde_json::{Value, json};
use std::{
    collections::VecDeque,
    io,
    path::PathBuf,
    process::Stdio,
    sync::{
        Arc, Mutex,
        atomic::{AtomicU64, Ordering::Relaxed},
    },
    time::Duration,
};
use tokio::{
    io::{AsyncBufReadExt, AsyncWriteExt, BufReader},
    process::{Child, ChildStdin, ChildStdout, Command},
    sync::{Semaphore, SemaphorePermit},
    time::timeout,
};

#[derive(Clone)]
pub struct ScriptWorkers(Arc<Pool>);

struct Pool {
    capacity: usize,
    available: Semaphore,
    idle: Mutex<VecDeque<Option<Worker>>>,
    stalls: AtomicU64,
    handoffs: AtomicU64,
    launch: fn() -> io::Result<Command>,
}

struct Slot<'a> {
    pool: &'a Pool,
    _permit: SemaphorePermit<'a>,
    worker: Option<Worker>,
}

impl Drop for Slot<'_> {
    fn drop(&mut self) {
        // Return the slot before releasing the permit, even on cancellation.
        self.pool.idle.lock().unwrap().push_back(self.worker.take());
    }
}

struct Worker {
    child: Child,
    input: ChildStdin,
    output: BufReader<ChildStdout>,
}

impl Default for ScriptWorkers {
    fn default() -> Self {
        Self::with_launcher(runner_command)
    }
}

impl ScriptWorkers {
    fn with_launcher(launch: fn() -> io::Result<Command>) -> Self {
        Self::pool(2, launch)
    }

    pub fn for_seasons() -> Self {
        let cpus = std::thread::available_parallelism().map_or(2, usize::from);
        Self::season_pool(cpus.clamp(2, 8))
    }

    pub(crate) fn season_pool(count: usize) -> Self {
        Self::pool(count, runner_command)
    }

    pub fn capacity(&self) -> usize {
        self.0.capacity
    }

    fn pool(count: usize, launch: fn() -> io::Result<Command>) -> Self {
        Self(Arc::new(Pool {
            capacity: count,
            available: Semaphore::new(count),
            idle: Mutex::new((0..count).map(|_| None).collect()),
            stalls: AtomicU64::new(0),
            handoffs: AtomicU64::new(0),
            launch,
        }))
    }

    pub async fn execute(&self, request: &Value) -> Result<Value, String> {
        let mut slot = self.acquire().await;
        let worker = slot.take_live()?.map_or_else(|| self.launch(), Ok)?;
        slot.exchange(worker, request).await
    }

    pub async fn execute_season(&self, request: &Value) -> Result<Value, String> {
        let mut slot = self.acquire().await;
        let worker = match slot.take_live()? {
            Some(worker) => worker,
            None => {
                // Only a fixed host probe gets the cold filesystem/V8 startup
                // allowance. Never send a player's bundle under this deadline.
                timeout(Duration::from_secs(10), self.start_season_worker())
                    .await
                    .map_err(|_| "season script worker startup timeout")??
            }
        };
        // A V8 budget failure is a complete response. Only a stalled pipe
        // can hand the still-uncommitted request to another warm process.
        if let Ok(result) =
            timeout(Duration::from_millis(350), slot.exchange(worker, request)).await
        {
            return result;
        }
        self.0.stalls.fetch_add(1, Relaxed);
        let stalled = "season script worker timeout";
        let mut next = self.warm_spare().ok_or(stalled)?;
        let worker = next.take_live()?.ok_or(stalled)?;
        let reply = timeout(Duration::from_millis(150), next.exchange(worker, request))
            .await
            .map_err(|_| stalled)??;
        self.0.handoffs.fetch_add(1, Relaxed);
        Ok(reply)
    }

    fn warm_spare(&self) -> Option<Slot<'_>> {
        let permit = self.0.available.try_acquire().ok()?;
        let mut idle = self.0.idle.lock().unwrap();
        let index = idle.iter().position(Option::is_some)?;
        Some(Slot {
            pool: &self.0,
            _permit: permit,
            worker: idle.remove(index)?,
        })
    }

    pub fn transport_counts(&self) -> (u64, u64) {
        (self.0.stalls.load(Relaxed), self.0.handoffs.load(Relaxed))
    }

    fn launch(&self) -> Result<Worker, String> {
        Worker::spawn((self.0.launch)().map_err(message)?)
    }

    async fn start_season_worker(&self) -> Result<Worker, String> {
        let pool = self.clone();
        let mut worker = tokio::task::spawn_blocking(move || pool.launch())
            .await
            .map_err(message)??;
        let probe = json!({
            "bundle": {
                "sourceHash": "season-warmup",
                "code": "var __arenaRule = {decide: () => ({intents: []})};"
            },
            "context": {"tick": 0}
        });
        let ready = worker.exchange(&probe).await?;
        if ready["decision"]["intents"] != json!([]) {
            return Err("season script worker startup failed".into());
        }
        Ok(worker)
    }

    async fn acquire(&self) -> Slot<'_> {
        // One FIFO wait queue for all tables. Any returned worker can serve
        // its head; no waiter is pinned to a particular busy child.
        let permit = self.0.available.acquire().await.unwrap();
        let worker = self.0.idle.lock().unwrap().pop_front().unwrap();
        Slot {
            pool: &self.0,
            _permit: permit,
            worker,
        }
    }
}

impl Slot<'_> {
    fn take_live(&mut self) -> Result<Option<Worker>, String> {
        let Some(mut worker) = self.worker.take() else {
            return Ok(None);
        };
        Ok(worker
            .child
            .try_wait()
            .map_err(message)?
            .is_none()
            .then_some(worker))
    }

    async fn exchange(mut self, mut worker: Worker, request: &Value) -> Result<Value, String> {
        // Ownership leaves the slot during exchange: cancellation also drops
        // the child, so its pending response cannot become another tick's result.
        let response = worker.exchange(request).await?;
        self.worker = Some(worker);
        Ok(response)
    }
}

impl Worker {
    fn spawn(mut command: Command) -> Result<Self, String> {
        let mut child = command
            .env_remove("ARENA_SEASON_EDGE_KEY")
            .env_remove("ARENA_SEASON_SEAT_KEY")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::inherit())
            .kill_on_drop(true)
            .spawn()
            .map_err(message)?;
        Ok(Self {
            input: child.stdin.take().expect("piped runner stdin"),
            output: BufReader::new(child.stdout.take().expect("piped runner stdout")),
            child,
        })
    }

    async fn exchange(&mut self, request: &Value) -> Result<Value, String> {
        let mut bytes = serde_json::to_vec(request).map_err(message)?;
        bytes.push(b'\n');
        self.input.write_all(&bytes).await.map_err(message)?;
        self.input.flush().await.map_err(message)?;
        let mut line = String::new();
        if self.output.read_line(&mut line).await.map_err(message)? == 0 {
            return Err("script runner closed its response stream".into());
        }
        serde_json::from_str(&line).map_err(message)
    }
}

fn runner_command() -> io::Result<Command> {
    let path = std::env::var_os("ARENA_SCRIPT_RUNNER")
        .map(PathBuf::from)
        .map(Ok)
        .unwrap_or_else(|| {
            std::env::current_exe()
                .map(|path| path.with_file_name("skyscraper-arena-script-runner"))
        })?;
    Ok(Command::new(path))
}

fn message(error: impl std::fmt::Display) -> String {
    error.to_string()
}

#[cfg(all(test, unix))]
mod tests;
