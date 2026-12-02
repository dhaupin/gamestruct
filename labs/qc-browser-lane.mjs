/**
 * QC harness — a real browser driving a real door over fetch, plus the embedded bundle as a classic script
 *
 * NOT part of `npm test`: it needs a real browser / the official MCP SDK,
 * which the package must not depend on. Install them in a scratch dir and
 * point the harness at it:
 *
 *   mkdir -p /workspace/qc && cd /workspace/qc && npm init -y
 *   npm i playwright @modelcontextprotocol/sdk && npx playwright install chromium
 *   GAMESTRUCT_QC_DEPS=/workspace/qc/node_modules node labs/qc-browser-lane.mjs
 */

import { createRequire } from 'node:module';
const DEPS = process.env.GAMESTRUCT_QC_DEPS;
if (!DEPS) {
    console.error('set GAMESTRUCT_QC_DEPS to a node_modules dir holding the harness deps');
    process.exit(2);
}
const req = createRequire(DEPS + '/');
const ROOT = new URL('..', import.meta.url).pathname;

const { chromium } = req('playwright');

const { buildBridge } = await import(ROOT + 'lib/adapters/webform.mjs');
const { createHandler } = await import(ROOT + 'lib/bindings/http.mjs');
const { bundleEmbedded } = await import(ROOT + 'lib/bundle.mjs');

// fiction), plus the embedded bundle loaded as a CLASSIC SCRIPT.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const MIME = { '.mjs': 'text/javascript', '.js': 'text/javascript', '.html': 'text/html' };

// The door: a plain form surface (the generality receipt) with eyes off.
const bridge = buildBridge({
    surface: 'contact',
    fields: [
        { id: 'name', label: 'Your name', type: 'text' },
        { id: 'topic', label: 'Topic', type: 'select', options: ['Sales', 'Support'] },
    ],
    submit: { label: 'Send' },
}, { send: async (verb, args) => ({ ok: true, verb, args }) });
const door = createHandler(bridge);

// The embedded bundle, built by the library and served as a classic script.
const bundle = bundleEmbedded({ globalName: 'GamestructEmbedded' });

const PAGE = `<!doctype html><html><body>
<button id="go">Send</button>
<script src="/embedded.js"></script>
<script type="module">
import { DoorClient } from '/lib/adapters/vant.mjs';
const out = {};
const client = new DoorClient({ url: location.origin });
try {
    const snap = await client.observe();
    out.observe = { ok: snap.ok, nodes: (snap.nodes || []).length, surface: snap.surface, reason: snap.reason, raw: JSON.stringify(snap).slice(0, 300) };
    const cat = await client.catalog();
    out.catalog = { ok: cat.ok, tools: (cat.tools || []).map((t) => t.name) };
    const found = await client.find({ role: 'button' });
    out.find = found && found.id;
    const act = await client.act('form:field:name', 'set_value', 'Ada');
    out.act = { ok: act.ok, detail: act.detail };
    const observed = await client.observe();
    out.after = (observed.nodes || []).find((n) => n.id === 'form:field:name').value;
    const waited = await client.waitFor({ handle_present: 'form:submit' }, 1000);
    out.wait = { ok: waited.ok, reason: waited.reason };
    const ev = await client.events(-1);
    out.events = { ok: ev.ok, count: (ev.events || []).length };
    const blind = await client.see({ label: 'now' });
    out.see = { ok: blind.ok, reason: blind.reason };
} catch (e) {
    out.threw = String(e && e.message ? e.message : e);
}
// The embedded bundle: a classic-script global, a facade built client-side,
// the host publishing JSON on a side channel.
try {
    out.bundle = { loaded: typeof window.GamestructEmbedded === 'object', primitives: window.GamestructEmbedded && window.GamestructEmbedded.PRIMITIVES, version: window.GamestructEmbedded && window.GamestructEmbedded.version };
    const hostTree = [{ id: 'ui:start', role: 'button', name: 'Start game', actions: ['activate'] }];
    window.__side = undefined;
    const facade = window.GamestructEmbedded.createFacade({
        callbacks: {
            observe: () => { window.__side = JSON.stringify({ ok: true, frame: 3, surface: 'godot', nodes: hostTree, summary: {} }); },
            act: (payload) => { window.__side = JSON.stringify({ ok: true, id: JSON.parse(payload).id, verb: 'activate', detail: 'ran' }); },
            events: () => { window.__side = JSON.stringify({ ok: true, frame: 3, events: [] }); },
        },
        read: () => window.__side,
        clear: () => { window.__side = undefined; },
    });
    const o = facade.observe();
    out.embeddedObserve = { ok: o.ok, nodes: o.nodes.length, frame: o.frame };
    const a = facade.act('ui:start', 'activate');
    out.embeddedAct = { ok: a.ok, detail: a.detail };
    const w = await facade.waitFor({ handle_present: 'ui:start' }, 500);
    out.embeddedWait = { ok: w.ok };
} catch (e) {
    out.bundleThrew = String(e && e.message ? e.message : e);
}
window.__out = out;
</script></body></html>`;

const server = http.createServer(async (req, res) => {
    const url = req.url.split('?')[0];
    if (url === '/') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(PAGE); }
    if (url === '/favicon.ico') { res.writeHead(204); return res.end(); }
    if (url === '/embedded.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end(bundle); }
    if (['/observe', '/act', '/wait_for', '/events', '/see', '/health'].includes(url)) {
        let body = '';
        for await (const chunk of req) body += chunk;
        const result = await door({ method: req.method, url: req.url, headers: req.headers, body: body || undefined });
        res.writeHead(result.status, result.headers);
        return res.end(JSON.stringify(result.body));
    }
    const file = path.join(ROOT, url);
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end('no'); }
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));

const browser = await chromium.launch();
const page = await browser.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
await page.goto('http://127.0.0.1:' + server.address().port + '/', { waitUntil: 'networkidle' });
await page.waitForFunction(() => window.__out, null, { timeout: 15000 });
const out = await page.evaluate(() => window.__out);
console.log(JSON.stringify(out, null, 2));
console.log('--- page errors:', errors.length ? errors : 'none');
await browser.close();
server.close();
