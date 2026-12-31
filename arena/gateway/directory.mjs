const timeout = 1500;
class DirectoryError extends Error {}

export function shardFor(id) {
  const found = /^(?:official|short|test)-(?:([0-9]+)-)?[0-9]+$/.exec(id);
  return found && (found[1] ?? "0");
}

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
  if (!Array.isArray(entry?.seasons)) throw new DirectoryError("format");
  if (entry.joinMode !== joinMode) throw new DirectoryError("mode");
  if (entry.seasons.some(s => shardFor(s?.id) !== shard)) throw new DirectoryError("shard");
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
  seasons.sort((a,b) => b.opensAt - a.opensAt ||
    (b.admission === "open") - (a.admission === "open") ||
    a.players / a.capacity - b.players / b.capacity || a.id.localeCompare(b.id));
  return {
    ...(joinMode && { joinMode }),
    now: Math.floor(Date.now()/1000),
    nextOpen: up.length ? Math.min(...up.map(node => node.nextOpen)) : null,
    seasons,
    shards: { available: up.length, total: nodes.size },
  };
}
