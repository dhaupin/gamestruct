/**
 * QC harness — parallel primitives against one door (the ring, the tree, async handlers)
 *
 * NOT part of `npm test`: it needs a real browser / the official MCP SDK,
 * which the package must not depend on. Install them in a scratch dir and
 * point the harness at it:
 *
 *   mkdir -p /workspace/qc && cd /workspace/qc && npm init -y
 *   npm i playwright @modelcontextprotocol/sdk && npx playwright install chromium
 *   GAMESTRUCT_QC_DEPS=/workspace/qc/node_modules node labs/qc-load.mjs
 */

import { createRequire } from 'node:module';
const DEPS = process.env.GAMESTRUCT_QC_DEPS;
if (!DEPS) {
    console.error('set GAMESTRUCT_QC_DEPS to a node_modules dir holding the harness deps');
    process.exit(2);
}
const req = createRequire(DEPS + '/');
const ROOT = new URL('..', import.meta.url).pathname;

const { Bridge } = await import(ROOT + 'lib/bridge.mjs');
const { ROLES } = await import(ROOT + 'lib/roles.mjs');
const { createHandler } = await import(ROOT + 'lib/bindings/http.mjs');

import http from 'node:http';

const bridge = new Bridge({ name: 'load' });
for (let i = 0; i < 5; i += 1) {
    bridge.tree.add(null, { id: 'ui:f' + i, role: ROLES.TEXTBOX, name: 'Field ' + i, value: '' });
}
bridge.tree.add(null, { id: 'ui:go', role: ROLES.BUTTON, name: 'Go' });
let slow = 0;
bridge.on('ui:go', { activate: async () => { const me = ++slow; await new Promise((r) => setTimeout(r, 150)); return 'done:' + me; } });
for (let i = 0; i < 5; i += 1) {
    bridge.on('ui:f' + i, { set_value: (v) => { bridge.tree.get('ui:f' + i).value = v; return v; } });
}
const door = createHandler(bridge);
const server = http.createServer(async (req, res) => {
    let body = '';
    for await (const c of req) body += c;
    const r = await door({ method: req.method, url: req.url, headers: req.headers, body: body || undefined });
    res.writeHead(r.status, r.headers);
    res.end(JSON.stringify(r.body));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = 'http://127.0.0.1:' + server.address().port;
const post = async (path, body) => {
    const res = await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
};
const get = async (path) => {
    const res = await fetch(base + path);
    return { status: res.status, body: await res.json() };
};

const report = {};
const t0 = Date.now();

// 1. 300 parallel acts across 5 handles
const acts = [];
for (let i = 0; i < 300; i += 1) acts.push(post('/act', { id: 'ui:f' + (i % 5), verb: 'set_value', value: 'v' + i }));
const actResults = await Promise.all(acts);
report.acts = {
    total: actResults.length,
    ok: actResults.filter((r) => r.status === 200 && r.body.ok).length,
    statuses: [...new Set(actResults.map((r) => r.status))],
};

// 2. 100 parallel observes while acting
const mixed = [];
for (let i = 0; i < 100; i += 1) {
    mixed.push(get('/observe'));
    mixed.push(post('/act', { id: 'ui:f' + (i % 5), verb: 'set_value', value: 'm' + i }));
}
const mixedResults = await Promise.all(mixed);
const observes = mixedResults.filter((r) => Array.isArray(r.body.nodes));
report.mixed = {
    observes: observes.length,
    consistent: observes.every((r) => r.body.nodes.length === r.body.summary.nodes),
    allOk: mixedResults.every((r) => r.status === 200),
};

// 3. 40 parallel slow acts (an async handler)
const slowResults = await Promise.all(Array.from({ length: 40 }, () => post('/act', { id: 'ui:go', verb: 'activate' })));
report.slow = {
    ok: slowResults.filter((r) => r.body.ok).length,
    distinctDetails: new Set(slowResults.map((r) => JSON.stringify(r.body.detail))).size,
    elapsedMs: Date.now() - t0,
};

// 4. 20 parallel waits on a predicate that is already true
const waits = await Promise.all(Array.from({ length: 20 }, () => post('/wait_for', { predicate: { handle_present: 'ui:go' }, timeoutMs: 2000 })));
report.waits = { ok: waits.filter((r) => r.body.ok).length, statuses: [...new Set(waits.map((r) => r.status))] };

// 5. the ring: frame monotonic, events are the set_value changes
const ring = await get('/events?since=-1');
report.ring = {
    frame: ring.body.frame,
    events: ring.body.events.length,
    monotonic: ring.body.events.every((e, i, a) => i === 0 || e.frame >= a[i - 1].frame),
};

// 6. final tree integrity
const final = await get('/observe');
const ids = final.body.nodes.map((n) => n.id);
report.final = {
    nodes: ids.length,
    unique: new Set(ids).size === ids.length,
    values: final.body.nodes.filter((n) => n.id.startsWith('ui:f')).map((n) => n.value),
};

console.log(JSON.stringify(report, null, 2));
server.close();
