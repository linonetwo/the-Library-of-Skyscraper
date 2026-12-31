# Local Wiki server

Use Node 22 or later. Run `npm ci` once, then `npm start` in this directory.
Open http://localhost:3000 (forward only port 3000 in a remote workspace).

`server.cjs` alternates TiddlyWiki between loopback ports **3001/3002** behind a development HTTP
proxy on **0.0.0.0:3000**. Native `fs.watch` watches the repository's `wiki`
directory recursively. After a 600 ms debounce, source changes start a replacement
on the other port while the current instance serves requests. Once `/status`
succeeds the proxy switches ports and notifies existing tabs via SSE. The old
instance gets up to 30 seconds to finish downloads and saves. The proxy closes
any remaining responses, sends SIGTERM, and escalates to SIGKILL after 2 seconds
if the retiring process has not exited. The cold-start
page refreshes automatically. Allow memory for two wiki processes during updates.
Open story titles are retained in session storage across automatic reloads.
Unsaved editor drafts should be saved before editing source files externally.

StoryList, HistoryList, the active `$:/palette`, `$:/state/`, and `$:/temp/` changes are excluded so
browser navigation and transient UI writes do not cause restart loops. Hidden
files and the `output` directory are ignored. Content edits made in the browser
also trigger a reload after TiddlyWiki writes them to disk. Filesystem and
tiddlyweb plugins provide persistence and HTTP sync; they do **not** watch and
reload externally edited source files themselves.

This is a local development service with unauthenticated Wiki write access;
use it on a trusted workspace connection. Stop `npm start` with Ctrl-C to stop
both processes. No bundler or framework is involved.

Startup keeps checking the same child’s `/status` until it succeeds or that child
stops. After 120 seconds it logs one slow-start warning and continues waiting;
a late successful response still enables the proxy and advances the reload
revision. Stop cancels that startup wait. Signal-terminated children are treated
as exited before a source-change restart.

Run the isolated lifecycle checks with `node --test server.test.cjs`. They use
short controlled delays and ephemeral HTTP ports, not the running Wiki ports.
