// Development-only proxy: source changes restart TiddlyWiki and notify open tabs.
const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");
const { spawn } = require("node:child_process");
const wiki = path.resolve(__dirname, "../../wiki");
const clients = new Set();
const uiState =
  /^(?:\$:\/(?:StoryList|HistoryList|palette$|state\/|temp\/)|\$__?(?:StoryList|HistoryList|palette$|state_|temp_))/;
let child,
  candidate,
  port = 3001,
  timer,
  restarting = false,
  pending = false,
  stopping = false,
  readiness;
let revision = Date.now();
const script = `<script>(()=>{let rev;const e=new EventSource('/__wiki_events');e.onmessage=m=>{const n=JSON.parse(m.data);if(rev!==undefined&&rev!==n){try{sessionStorage.setItem('wiki-open-story',JSON.stringify($tw.wiki.getTiddlerList('$:/StoryList')))}catch(_){}location.reload()}rev=n};const t=setInterval(()=>{if(window.$tw&&$tw.boot&&$tw.rootWidget&&$tw.wiki){clearInterval(t);const s=sessionStorage.getItem('wiki-open-story');if(s){sessionStorage.removeItem('wiki-open-story');$tw.wiki.addTiddler({title:'$:/StoryList',list:JSON.parse(s)})}}},100)})()</script>`;
function announce() {
  for (const res of clients) res.write(`data: ${JSON.stringify(revision)}\n\n`);
}
// One startup keeps observing its own child until ready, stopped, or failed.
function hasExited(proc) {
  return proc.exitCode !== null || proc.signalCode !== null;
}
function waitReady(proc, {
  signal,
  statusUrl = "http://127.0.0.1:3001/status",
  slowAfterMs = 120000,
  pollMs = 250,
  onSlow = () => console.warn("TiddlyWiki startup is slow; still waiting for /status"),
} = {}) {
  return new Promise((resolve, reject) => {
    let retryTimer, request, settled = false;
    const slowTimer = setTimeout(onSlow, slowAfterMs);
    function finish(error) {
      if (settled) return;
      settled = true;
      clearTimeout(slowTimer);
      clearTimeout(retryTimer);
      proc.removeListener("exit", exited);
      proc.removeListener("error", failed);
      signal?.removeEventListener("abort", exited);
      request?.destroy();
      if (error) reject(error);
      else resolve();
    }
    function exited() { finish(Error("TiddlyWiki stopped")); }
    function failed(error) { finish(error); }
    function retry() {
      if (!settled) retryTimer = setTimeout(poll, pollMs);
    }
    function poll() {
      if (settled) return;
      if (hasExited(proc) || signal?.aborted) return exited();
      request = http.get(statusUrl, (res) => {
        res.resume();
        if (hasExited(proc) || signal?.aborted) return exited();
        if (res.statusCode === 200) finish();
        else retry();
      });
      request.on("error", retry);
      request.setTimeout(1000, () => request.destroy());
    }
    proc.once("exit", exited);
    proc.once("error", failed);
    signal?.addEventListener("abort", exited, { once: true });
    poll();
  });
}
function stopChild(proc, graceMs = 2000) {
  if (!proc || hasExited(proc)) return Promise.resolve();
  return new Promise((resolve) => {
    const force = setTimeout(() => {
      if (!hasExited(proc)) proc.kill("SIGKILL");
      done();
    }, graceMs);
    function done() {
      clearTimeout(force);
      proc.removeListener("exit", done);
      proc.removeListener("error", done);
      resolve();
    }
    proc.once("exit", done);
    proc.once("error", done);
    // signalCode is non-null after signal termination while exitCode stays null.
    if (hasExited(proc)) done();
    else proc.kill("SIGTERM");
  });
}
async function restart() {
  if (stopping) return;
  if (restarting) {
    pending = true;
    return;
  }
  restarting = true;
  try {
    const nextPort = child && port === 3001 ? 3002 : 3001;
    candidate = spawn(
      process.execPath,
      [
        path.join(__dirname, "node_modules/tiddlywiki/tiddlywiki.js"),
        "+plugins/tiddlywiki/filesystem",
        "+plugins/tiddlywiki/tiddlyweb",
        wiki,
        "--listen",
        "host=127.0.0.1",
        `port=${nextPort}`,
      ],
      { stdio: "inherit" },
    );
    const startedChild = candidate;
    console.log("TiddlyWiki PID", candidate.pid, "internal port", nextPort);
    readiness = new AbortController();
    await waitReady(candidate, {
      signal: readiness.signal,
      statusUrl: `http://127.0.0.1:${nextPort}/status`,
    });
    if (stopping) return;
    const previous = child;
    child = startedChild;
    port = nextPort;
    candidate = undefined;
    child.on("error", console.error);
    child.once("exit", () => {
      if (child === startedChild && !stopping) {
        child = undefined;
        schedule();
      }
    });
    revision++;
    announce();
    console.log("Wiki ready; revision", revision);
    if (previous) {
      await drain(previous);
      await stopChild(previous);
    }
  } catch (error) {
    if (!stopping) console.error(error);
    await stopChild(candidate);
    candidate = undefined;
    if (!child && !stopping) timer=setTimeout(restart,5000);
  } finally {
    readiness = undefined;
    restarting = false;
    if (pending && !stopping) {
      pending = false;
      schedule();
    }
  }
}
// Keep the previous listener alive while an in-flight wiki download or save finishes.
const inflight = new Map();
function track(proc, res) {
  const group = inflight.get(proc) || { responses: new Set() };
  inflight.set(proc, group);
  group.responses.add(res);
  res.once("close", () => {
    group.responses.delete(res);
    if (!group.responses.size) {
      inflight.delete(proc);
      group.drained?.();
    }
  });
}
function drain(proc, timeoutMs = 30000) {
  const group = inflight.get(proc);
  if (!group) return Promise.resolve();
  // Traffic has already switched. A stalled client must not hold up the next reload.
  return new Promise(resolve => {
    const deadline = setTimeout(() => {
      inflight.delete(proc);
      for (const res of group.responses) res.destroy();
      resolve();
    }, timeoutMs);
    group.drained = () => {
      clearTimeout(deadline);
      resolve();
    };
  });
}
function schedule() {
  if (stopping) return;
  clearTimeout(timer);
  timer = setTimeout(restart, 600);
}
let watcher, server, heartbeat;
function start() {
  watcher = fs.watch(wiki, { recursive: true }, (event, filename) => {
    if (!filename) return;
    const relative = String(filename);
    if (relative.split(path.sep).some((p) => p.startsWith(".") || p === "output"))
      return;
    const base = path.basename(relative).replace(/\.tid$/, "");
    if (uiState.test(base)) return;
    try {
      const fd = fs.openSync(path.join(wiki, relative), "r");
      const buffer = Buffer.alloc(2048);
      const size = fs.readSync(fd, buffer, 0, 2048, 0);
      fs.closeSync(fd);
      const title = buffer.toString("utf8", 0, size).match(/^title: (.+)$/m);
      if (title && uiState.test(title[1])) return;
    } catch (_) {}
    console.log("Wiki source changed:", relative);
    schedule();
  });
  server = http.createServer((req, res) => {
    if (req.url === "/__wiki_events") {
      res.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
      });
      res.write(": connected\n\n");
      clients.add(res);
      if (child) res.write(`data: ${JSON.stringify(revision)}\n\n`);
      req.on("close", () => clients.delete(res));
      return;
    }
    if (!child) {
      res.writeHead(503, { "Retry-After": "3", "Cache-Control":"no-store", "Content-Type":"text/html; charset=utf-8" });
      res.end('<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="3"><title>正在载入书苑</title><p>正在载入知识库，页面将自动刷新。</p>');
      return;
    }
    track(child, res);
    const upstream = http.request(
      {
        hostname: "127.0.0.1",
        port,
        path: req.url,
        method: req.method,
        headers: { ...req.headers, "accept-encoding": "identity" },
      },
      (response) => {
        const html = /text\/html/.test(response.headers["content-type"] || "");
        const headers = { ...response.headers };
        if (html) {
          delete headers["content-length"];
          delete headers.etag;
          res.writeHead(response.statusCode, headers);
          const chunks = [];
          response.on("data", (chunk) => chunks.push(chunk));
          response.on("end", () =>
            res.end(
              Buffer.concat(chunks)
                .toString()
                .replace("</body>", script + "</body>"),
            ),
          );
        } else {
          res.writeHead(response.statusCode, headers);
          response.pipe(res);
        }
      },
    );
    upstream.on("error", () => {
      if (!res.headersSent) res.writeHead(502);
      res.end("Wiki unavailable");
    });
    req.pipe(upstream);
  });
  heartbeat = setInterval(() => {
    for (const res of clients) res.write(": heartbeat\n\n");
  }, 15000);
  function stop() {
    stopping = true;
    readiness?.abort();
    watcher.close();
    clearTimeout(timer);
    clearInterval(heartbeat);
    for (const res of clients) res.end();
    server.close();
    if (child) child.kill("SIGTERM");
    if (candidate) candidate.kill("SIGTERM");
  }
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
  server.listen(3000, "0.0.0.0", () =>
    console.log("Wiki proxy listening on 0.0.0.0:3000"),
  );
  restart();
}
if (require.main === module) start();
module.exports = { waitReady, stopChild, uiState, track, drain };
