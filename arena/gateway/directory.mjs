const timeout = 1500;

export function shardFor(id) {
  const found = /^(?:official|short|test)-(?:([0-9]+)-)?[0-9]+$/.exec(id);
  return found && (found[1] ?? "0");
}

export async function listing(shard, base, joinMode) {
  const response = await fetch(new URL("/api/seasons", base), {
    signal: AbortSignal.timeout(timeout),
    redirect: "error",
  });
  if (!response.ok) throw Error(`directory ${response.status}`);
  const entry = await response.json();
  if (entry.joinMode !== joinMode) throw Error("join mode mismatch");
  if (entry.seasons.some(s => shardFor(s.id) !== shard)) throw Error("shard mismatch");
  return entry;
}

export async function directory(nodes, joinMode) {
  const results = await Promise.allSettled([...nodes].map(([shard, base]) => listing(shard, base, joinMode)));
  const up = results.flatMap(r => r.status === "fulfilled" ? [r.value] : []);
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
