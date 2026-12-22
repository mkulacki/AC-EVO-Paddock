// Runs the leaderboard Worker (worker.js) locally under Node, with a D1-shaped wrapper around node:sqlite,
// so Curb & Apex can be tested against it before anything goes online.
//   npm run board              -> http://127.0.0.1:8787, database in leaderboard/.local/board.db
//   BOARD_PORT, BOARD_DB       change the port / database file;  BOARD_RATE_SALT  the IP-hash salt (live: wrangler secret
//                              RATE_SALT, required; here a random one per start unless set);  BOARD_ADMINS  SteamIDs of the admins (live: wrangler secret ADMINS)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import worker from './worker.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));

/** A D1-like database (prepare().bind().first/all/run) over node:sqlite. */
export function localD1(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(fs.readFileSync(path.join(HERE, 'schema.sql'), 'utf8'));
  // the migrations, statement by statement (a column added before is skipped), as they ran on the live database
  const dir = path.join(HERE, 'migrations');
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) {
    const sql = fs.readFileSync(path.join(dir, f), 'utf8').replace(/--[^\n]*/g, '');
    for (const st of sql.split(';').map((x) => x.trim()).filter(Boolean)) {
      try { db.exec(st); } catch (e) { if (!/duplicate column/i.test(e.message)) throw e; }
    }
  }
  const stmt = (sql, args) => ({
    bind: (...a) => stmt(sql, a),
    async first(col) { const r = db.prepare(sql).get(...args); return r == null ? null : col ? r[col] : { ...r }; },
    async all() { return { results: db.prepare(sql).all(...args).map((r) => ({ ...r })), meta: {} }; },
    async run() { const r = db.prepare(sql).run(...args); return { meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } }; },
  });
  return { prepare: (sql) => stmt(sql, []), close: () => db.close() };
}

// The website's files (site/), the way Cloudflare serves them: /board is board.html, /board.html redirects to /board,
// an unknown address gets 404.html. The rules of site/_headers for every page are sent too, so its CSP is tested.
const SITE = path.join(HERE, 'site');
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.txt': 'text/plain', '.xml': 'application/xml' };
const siteHeaders = () => Object.fromEntries(fs.readFileSync(path.join(SITE, '_headers'), 'utf8').split(/\r?\n(?=\S)/)[0].split(/\r?\n/).slice(1).filter(Boolean).map((l) => [l.slice(0, l.indexOf(':')).trim(), l.slice(l.indexOf(':') + 1).trim()]));
function siteFile(url) {
  const p = decodeURIComponent(url.pathname);
  if (p.endsWith('.html')) return { redirect: `${p.slice(0, -5).replace(/index$/, '')}${url.search}` };
  for (const f of [p, `${p}.html`, `${p}index.html`]) {
    const file = path.join(SITE, f);
    if (file.startsWith(SITE + path.sep) && !path.basename(file).startsWith('_') && fs.statSync(file, { throwIfNoEntry: false })?.isFile()) return { file };
  }
  return null;
}
const ASSETS = { async fetch(req) {
  let hit = null; try { hit = siteFile(new URL(req.url)); } catch { /* a badly encoded address: not found */ }
  if (hit?.redirect) return new Response(null, { status: 307, headers: { location: hit.redirect } });
  const file = hit?.file ?? path.join(SITE, '404.html');
  return new Response(fs.readFileSync(file), { status: hit ? 200 : 404, headers: { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream', ...siteHeaders() } });
} };

/** Serves the Worker on 127.0.0.1:port; resolves to the http server. */
export function serve({ port = 8787, file = path.join(HERE, '.local', 'board.db'), fetchImpl = null, admins = process.env.BOARD_ADMINS || '',
  rateSalt = process.env.BOARD_RATE_SALT ?? crypto.randomBytes(16).toString('hex') } = {}) {
  const env = { ASSETS, DB: localD1(file), ADMINS: admins, RATE_SALT: rateSalt, ...(fetchImpl ? { FETCH: fetchImpl } : {}) };
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = chunks.length ? Buffer.concat(chunks) : undefined;
    const r = await worker.fetch(new Request(`http://${req.headers.host}${req.url}`, { method: req.method, headers: req.headers, body: req.method === 'GET' || req.method === 'HEAD' ? undefined : body }), env);
    res.writeHead(r.status, Object.fromEntries(r.headers));
    res.end(Buffer.from(await r.arrayBuffer()));
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve(server)));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.BOARD_PORT) || 8787;
  const file = process.env.BOARD_DB || path.join(HERE, '.local', 'board.db');
  await serve({ port, file });
  console.log(`Curb & Apex website and leaderboard (local) on http://127.0.0.1:${port}  database: ${file}`);
}
