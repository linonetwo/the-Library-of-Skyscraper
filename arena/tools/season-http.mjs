import { request } from 'node:http';

export function check(condition, reason) {
  if (!condition) throw new Failure(reason);
}
class Failure extends Error {}

function exchange(server, method, path, token, body, expected) {
  const signal = AbortSignal.any([server.signal, AbortSignal.timeout(30000)]);
  const headers = {};
  if (token) headers.authorization = `Bearer ${token}`;
  if (body) headers['content-type'] = 'application/json';
  return new Promise((resolve, reject) => {
    const req = request({
      hostname: '127.0.0.1', port: server.port, agent: false, signal,
      method, path: `/api/seasons${path}`, headers,
    }, res => {
      res.on('error', reject);
      res.setEncoding('utf8');
      let text = '';
      res.on('data', chunk => { text += chunk; });
      res.on('end', () => {
        try {
          check(expected ? res.statusCode === expected : res.statusCode >= 200 && res.statusCode < 300,
            `http${res.statusCode}`);
          resolve(JSON.parse(text));
        } catch (error) {
          reject(error);
        }
      });
    });
    req.on('error', reject);
    req.end(JSON.stringify(body));
  });
}

export function metrics() {
  const groups = new Map();
  async function send(server, name, method, path, validate, token, body, expected) {
    if (!groups.has(name)) groups.set(name, { times: [], failures: {} });
    const { times, failures } = groups.get(name);
    const start = performance.now();
    try {
      return validate(await exchange(server, method, path, token, body, expected));
    } catch (error) {
      const key = error instanceof Failure ? error.message :
        error instanceof SyntaxError ? 'json' :
        error.name === 'AbortError' ? 'timeoutOrAbort' : 'transportOrShape';
      failures[key] = (failures[key] ?? 0) + 1;
      throw new Error('request failed');
    } finally {
      times.push(performance.now() - start);
    }
  }
  function summary() {
    return Object.fromEntries(Array.from(groups, ([name, { times, failures }]) => {
      times.sort((a, b) => a - b);
      const p = n => +times[Math.ceil(times.length * n / 100) - 1].toFixed(2);
      return [name, {
        count: times.length, failed: Object.values(failures).reduce((a, b) => a + b, 0),
        failures, p50: p(50), p95: p(95), p99: p(99),
      }];
    }));
  }
  return { send, summary };
}
