import { createServer } from "node:http";
import { Readable } from "node:stream";
import { directory, listing, shardFor } from "./directory.mjs";
import { identityFromEnv, joinSigner } from "./identity.mjs";
import { attachMetrics } from "./metrics.mjs";

const root = "/api/seasons";

function answer(res, status, value) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(value));
}

// Scene ownership comes from the season id, not a browser session or load.
// In particular POST is never retried on a second authority.
async function forward(req, res, url, target, assertion) {
  const headers = assertion ?? {};
  if (!assertion && req.headers.authorization) headers.authorization = req.headers.authorization;
  if (req.headers["content-type"]) headers["content-type"] = req.headers["content-type"];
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

export function gateway(nodes, identity, metrics) {
  if (metrics && [...nodes.keys()].some(id => !/^\d+$/.test(id))) throw Error("invalid shard id");
  const sign = identity && joinSigner(identity);
  const joinMode = sign ? "edge" : undefined;
  let pending;
  // Share an in-flight scan, but never serve a cached result to players.
  const observe = metrics && attachMetrics(metrics, refresh);
  function refresh() {
    pending ??= directory(nodes, joinMode, observe).finally(() => { pending = null; });
    return pending;
  }
  return createServer(async (req, res) => {
    res.setHeader("cache-control", "no-store");
    const url = new URL(req.url, "http://local");
    if (url.pathname === "/healthz") return answer(res, 200, { ok: true });
    if (req.method === "GET" && [root, "/readyz"].includes(url.pathname)) {
      const report = await refresh();
      return answer(res, report.shards.available ? 200 : 503,
        url.pathname === root ? report : report.shards);
    }
    const id = /^\/api\/seasons\/([^/]+)\//.exec(url.pathname)?.[1];
    const shard = id && shardFor(id);
    const target = shard && nodes.get(shard);
    if (!target || !["POST", "GET"].includes(req.method)) {
      return answer(res, 404, { error: "找不到对应战区" });
    }
    try {
      let assertion;
      const settlement = url.pathname === `${root}/${id}/settlement`;
      const joining = req.method === "POST" && url.pathname === `${root}/${id}/join`;
      if (settlement && url.search) return answer(res, 400, { error: "结算不接受查询参数" });
      if (settlement || (sign && joining)) {
        assertion = await sign?.(req, id, settlement ? "settlement" : "join");
        if (!assertion) return answer(res, 401, { error: "需要已认证的战区账号" });
        // Direct requests need not have visited the directory. Never send an
        // assertion to a legacy anonymous node, even after a node replacement.
        await listing(shard, target, joinMode);
        // The authority checks the original quoted tag against the current
        // account's sealed result. Never drop an empty or invalid condition.
        if (settlement && req.method === "POST" && req.headers["if-match"] !== undefined) {
          assertion["if-match"] = req.headers["if-match"];
        }
      }
      await forward(req, res, url, target, assertion);
    } catch {
      answer(res, 503, { error: "本场服务暂时离线，请保留席位稍后重连" });
    }
  });
}

if (import.meta.main) {
  const nodes = new Map(Object.entries(JSON.parse(process.env.ARENA_SEASON_NODES)));
  const port = process.env.ARENA_GATEWAY_METRICS_PORT;
  if (port !== undefined && (!/^\d+$/.test(port) || +port < 1 || +port > 65535)) {
    throw Error("invalid ARENA_GATEWAY_METRICS_PORT");
  }
  const metrics = port === undefined ? undefined : createServer();
  gateway(nodes, identityFromEnv(process.env), metrics).listen(Number(process.env.ARENA_GATEWAY_PORT ?? 8798),
    process.env.ARENA_GATEWAY_BIND ?? "127.0.0.1");
  if (metrics) {
    // A scrape listener failure must not take the game API out of service.
    metrics.on("error", err => console.error(JSON.stringify({ event: "metrics", code: err.code })));
    metrics.listen(Number(port), "127.0.0.1");
  }
}
