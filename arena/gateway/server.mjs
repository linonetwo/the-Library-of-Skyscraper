import { createServer } from "node:http";
import { Readable } from "node:stream";
import { directory, shardFor } from "./directory.mjs";

const root = "/api/seasons";

function answer(res, status, value) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(value));
}

// Scene ownership comes from the season id, not a browser session or load.
// In particular POST is never retried on a second authority.
async function forward(req, res, url, target) {
  const headers = {};
  for (const key of ["authorization", "content-type"]) {
    if (req.headers[key]) headers[key] = req.headers[key];
  }
  const response = await fetch(new URL(url.pathname + url.search, target), {
    method: req.method,
    body: req.method === "POST" ? req : undefined,
    duplex: "half",
    headers,
    signal: AbortSignal.timeout(30000),
    redirect: "error",
  });
  res.writeHead(response.status, {
    "content-type": response.headers.get("content-type") ?? "application/json",
  });
  if (!response.body) return res.end();
  Readable.fromWeb(response.body).on("error", () => res.destroy()).pipe(res);
}

export function gateway(nodes) {
  let listing;
  return createServer(async (req, res) => {
    res.setHeader("cache-control", "no-store");
    const url = new URL(req.url, "http://local");
    if (url.pathname === "/healthz") return answer(res, 200, { ok: true });
    if (req.method === "GET" && [root, "/readyz"].includes(url.pathname)) {
      listing ??= directory(nodes).finally(() => { listing = null; });
      const report = await listing;
      return answer(res, report.shards.available ? 200 : 503,
        url.pathname === root ? report : report.shards);
    }
    const id = /^\/api\/seasons\/([^/]+)\//.exec(url.pathname)?.[1];
    const target = id && nodes.get(shardFor(id));
    if (!target || !["POST", "GET"].includes(req.method)) {
      return answer(res, 404, { error: "找不到对应战区" });
    }
    try {
      await forward(req, res, url, target);
    } catch {
      answer(res, 503, { error: "本场服务暂时离线，请保留席位稍后重连" });
    }
  });
}

if (import.meta.main) {
  const nodes = new Map(Object.entries(JSON.parse(process.env.ARENA_SEASON_NODES)));
  gateway(nodes).listen(Number(process.env.ARENA_GATEWAY_PORT ?? 8798),
    process.env.ARENA_GATEWAY_BIND ?? "127.0.0.1");
}
