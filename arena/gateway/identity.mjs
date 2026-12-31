import { createHmac } from "node:crypto";

// The URL is operator configuration, never derived from Host or forwarded headers.
export function identityFromEnv({ ARENA_GATEWAY_AUTH_URL: url, ARENA_SEASON_EDGE_KEY: edgeKey }) {
  if (url === undefined && edgeKey === undefined) return;
  if (!url || !edgeKey) throw Error("set both ARENA_GATEWAY_AUTH_URL and ARENA_SEASON_EDGE_KEY");
  const endpoint = new URL(url);
  return {
    edgeKey,
    async resolveSubject({ method, headers: { origin, cookie, "sec-fetch-site": site } }) {
      // Browsers can omit Origin on a same-origin GET. Never relax a write
      // or override an explicit (possibly mismatched) Origin.
      const sameOriginRead = method === "GET" && origin === undefined && site === "same-origin";
      if (!cookie || (origin !== endpoint.origin && !sameOriginRead)) return null;
      const response = await fetch(endpoint, {
        headers: { cookie }, redirect: "error", signal: AbortSignal.timeout(1500),
      });
      if ([401, 403].includes(response.status)) return null;
      if (!response.ok) throw Error("authentication unavailable");
      return (await response.json()).subject;
    },
  };
}

// Keep the original two-argument join call. Only the gateway selects the
// settlement domain; the client cannot supply an operation or a subject.
export function joinSigner({ resolveSubject, edgeKey }) {
  const key = Buffer.from(edgeKey ?? "", "base64url");
  if (typeof resolveSubject !== "function" || key.length !== 32 ||
      key.toString("base64url") !== edgeKey || !key.some(Boolean)) {
    throw Error("edge admission needs a subject resolver and a 32-byte base64url signing key");
  }
  return async (req, season, operation = "join") => {
    const subject = await resolveSubject(req);
    if (typeof subject !== "string" || !/^[a-zA-Z0-9._:@-]{1,128}$/.test(subject)) return null;
    const timestamp = String(Math.floor(Date.now() / 1000));
    const method = operation === "join" ? "POST" : req.method;
    const payload = [`arena-season-${operation}-v1`, method, `/api/seasons/${season}/${operation}`, timestamp, subject].join("\n");
    return {
      "x-arena-account": subject,
      "x-arena-timestamp": timestamp,
      "x-arena-signature": createHmac("sha256", key).update(payload).digest("base64url"),
    };
  };
}
