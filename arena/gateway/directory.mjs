const timeout = 1500;
class DirectoryError extends Error {}

export function shardFor(id) {
  if (typeof id !== "string") return null;
  const found = /^(?:official|short|test)-(?:([0-9]+)-)?[0-9]+$/.exec(id);
  return found && (found[1] ?? "0");
}

// Older listings omit some fields. Never coerce upstream objects during a shared scan.
const invalidNumber = value => value !== undefined && !Number.isFinite(value);

export async function listing(shard, base, joinMode) {
  const response = await fetch(new URL("/api/seasons", base), {
    signal: AbortSignal.timeout(timeout),
    redirect: "error",
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new DirectoryError("http");
  }
  const entry = await response.json();
  if (!Array.isArray(entry?.seasons) || invalidNumber(entry.nextOpen)) throw new DirectoryError("format");
  if (entry.joinMode !== joinMode) throw new DirectoryError("mode");
  for (const season of entry.seasons) {
    const owner = shardFor(season?.id);
    if (owner === null || invalidNumber(season.opensAt) ||
        invalidNumber(season.players) || invalidNumber(season.capacity)) {
      throw new DirectoryError("format");
    }
    if (owner !== shard) throw new DirectoryError("shard");
  }
  return entry;
}

async function probe([shard, base], joinMode) {
  const start = performance.now();
  let entry, reason;
  try {
    entry = await listing(shard, base, joinMode);
  } catch (error) {
    reason = error instanceof DirectoryError ? error.message :
      error.name === "TimeoutError" ? "timeout" :
      error instanceof SyntaxError ? "format" : "connection";
  }
  return { shard, entry, reason, ms: Math.round(performance.now() - start) };
}

export async function directory(nodes, joinMode, observe) {
  const results = await Promise.all([...nodes].map(node => probe(node, joinMode)));
  observe?.(results);
  const up = results.flatMap(r => r.entry ? [r.entry] : []);
  const seasons = up.flatMap(node => node.seasons);
  const openings = up.map(node => node.nextOpen).filter(Number.isFinite);
  seasons.sort((a,b) => b.opensAt - a.opensAt ||
    (b.admission === "open") - (a.admission === "open") ||
    a.players / a.capacity - b.players / b.capacity || a.id.localeCompare(b.id));
  return {
    ...(joinMode && { joinMode }),
    now: Math.floor(Date.now()/1000),
    nextOpen: openings.length ? Math.min(...openings) : null,
    seasons,
    shards: { available: up.length, total: nodes.size },
  };
}
