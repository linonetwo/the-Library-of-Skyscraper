// Only retain fixed-cardinality health data, never a directory or a response body.
export function attachMetrics(server, refresh) {
  let states = new Map();
  let completed, at;
  server.on("request", async (req, res) => {
    if (req.method !== "GET" || req.url !== "/metrics") return res.writeHead(404).end();
    if (at === undefined || performance.now() - at >= 10000) await refresh();
    res.writeHead(200, {
      "content-type": "text/plain; version=0.0.4; charset=utf-8",
      "cache-control": "no-store",
    });
    res.write("# TYPE arena_gateway_directory_timestamp_seconds gauge\n");
    res.write(`arena_gateway_directory_timestamp_seconds ${completed}\n`);
    res.write("# TYPE arena_gateway_shard_available gauge\n");
    for (const [shard, reason] of states) {
      res.write(`arena_gateway_shard_available{shard="${shard}"} ${reason ? 0 : 1}\n`);
    }
    res.end();
  });

  return results => {
    at = performance.now();
    completed = Math.floor(Date.now() / 1000);
    const previous = states;
    states = new Map();
    for (const { shard, reason, ms } of results) {
      if (previous.get(shard) !== reason) {
        console.error(JSON.stringify({ event: "shard", shard, reason: reason ?? "recovered", ms }));
      }
      states.set(shard, reason);
    }
  };
}
