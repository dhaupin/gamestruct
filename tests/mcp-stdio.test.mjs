// tests/mcp-stdio.test.mjs — the MCP stdio bridge over a live door (N33).
//
// The bridge adds no semantics: every call delegates to the SAME MCP handler
// over a bridge rebuilt from the door's current snapshot. The tests drive a
// REAL http door (the binding's own handler on a loopback server), so the
// whole chain is exercised: stdio JSON-RPC -> DoorClient -> /observe, /act,
// /events, /see -> the door's bridge.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import { Readable, Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import { Bridge } from '../lib/bridge.mjs';
import { ROLES, ACTIONS } from '../lib/roles.mjs';
import { createHandler as httpHandler } from '../lib/bindings/http.mjs';
import { DoorClient } from '../lib/adapters/vant.mjs';
import { doorNodes } from '../lib/adapters/synmergia.mjs';
import { createRemoteHandler, runStdio } from '../lib/mcp-stdio.mjs';
import { toolName } from '../lib/profiles/agent.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BIN = path.join(ROOT, 'bin', 'gamestruct.mjs');

function demoBridge(opts = {}) {
    const state = { started: false, name: '' };
    const bridge = new Bridge({ name: 'demo', see: opts.see || null });
    bridge.tree.add(null, { id: 'ui:start', role: ROLES.BUTTON, name: 'Start game' });
    bridge.tree.add(null, { id: 'ui:name', role: ROLES.TEXTBOX, name: 'Name', value: '' });
    bridge.tree.add(null, { id: 'ui:status', role: ROLES.STATUS, name: 'Ready' });
    bridge.on('ui:start', { activate: () => { state.started = true; return 'starting'; } });
    bridge.on('ui:name', { set_value: (v) => { state.name = v; return v; } });
    return { bridge, state };
}

/** Start a REAL http door from a bridge; returns its base url + a closer. */
async function startDoor(bridge, opts = {}) {
    const handler = httpHandler(bridge, opts);
    const server = http.createServer(async (req, res) => {
        let body = '';
        for await (const chunk of req) body += chunk;
        const out = await handler({ method: req.method, url: req.url, headers: req.headers, body });
        res.writeHead(out.status, { 'content-type': 'application/json' });
        res.end(JSON.stringify(out.body));
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    return {
        url: 'http://127.0.0.1:' + server.address().port,
        close: () => new Promise((resolve) => server.close(resolve)),
    };
}

/** Start a bare loopback server with a custom request function. */
async function startRaw(fn) {
    const server = http.createServer(async (req, res) => {
        let body = '';
        for await (const chunk of req) body += chunk;
        const out = await fn({ method: req.method, url: req.url, body });
        res.writeHead(out.status || 200, { 'content-type': 'application/json' });
        res.end(JSON.stringify(out.body));
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    return {
        url: 'http://127.0.0.1:' + server.address().port,
        close: () => new Promise((resolve) => server.close(resolve)),
    };
}

function sink() {
    const chunks = [];
    const stream = new Writable({
        write(chunk, _enc, cb) {
            chunks.push(String(chunk));
            cb();
        },
    });
    return { stream, lines: () => chunks.join('').split('\n').filter(Boolean).map((l) => JSON.parse(l)) };
}

test('initialize answers without a door and names the server', async () => {
    const handle = createRemoteHandler(new DoorClient({ url: 'http://127.0.0.1:1' }), { name: 'synmergia-door' });
    const res = await handle({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
    assert.equal(res.result.protocolVersion, '2024-11-05');
    assert.equal(res.result.serverInfo.name, 'synmergia-door');
});

test('tools/list and tools/call drive the live door', async () => {
    const { bridge, state } = demoBridge();
    const door = await startDoor(bridge);
    const handle = createRemoteHandler(new DoorClient({ url: door.url }));
    try {
        const list = await handle({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} });
        assert.ok(list.result.tools.length >= 2, 'the catalog came from the door');
        const actTool = toolName('ui:start');
        assert.ok(list.result.tools.some((t) => t.name === actTool));

        const call = await handle({
            jsonrpc: '2.0', id: 3, method: 'tools/call',
            params: { name: actTool, arguments: { verb: ACTIONS.ACTIVATE } },
        });
        assert.equal(call.result.isError, false);
        assert.equal(state.started, true, 'the act crossed the door');

        const set = await handle({
            jsonrpc: '2.0', id: 4, method: 'tools/call',
            params: { name: toolName('ui:name'), arguments: { verb: ACTIONS.SET_VALUE, value: 'Buffy' } },
        });
        assert.equal(set.result.isError, false);
        assert.equal(state.name, 'Buffy', 'a value write crossed the door as a value write');
    } finally {
        await door.close();
    }
});

test('observe is the folded tree; events come from the door ring', async () => {
    const { bridge } = demoBridge();
    const door = await startDoor(bridge);
    const handle = createRemoteHandler(new DoorClient({ url: door.url }));
    try {
        const obs = await handle({ jsonrpc: '2.0', id: 5, method: 'observe', params: {} });
        assert.ok(Array.isArray(obs.result.nodes));
        assert.ok(obs.result.nodes.some((n) => n.id === 'ui:start'));
        assert.equal(obs.result.summary.actionable, 2);

        bridge.act('ui:start');
        const ev = await handle({ jsonrpc: '2.0', id: 6, method: 'events', params: { since: -1 } });
        assert.ok(ev.result.events.length >= 1);
        assert.equal(ev.result.events[0].detail.id, 'ui:start');
    } finally {
        await door.close();
    }
});

test('see is refused by a blind door and served by a sighted one', async () => {
    const blind = demoBridge();
    const blindDoor = await startDoor(blind.bridge);
    const sighted = demoBridge({ see: async () => ({ ok: true, path: '/tmp/frame.png', bytes: 32 }) });
    const sightedDoor = await startDoor(sighted.bridge);
    try {
        const b = createRemoteHandler(new DoorClient({ url: blindDoor.url }));
        const refused = await b({ jsonrpc: '2.0', id: 7, method: 'see', params: {} });
        assert.ok(refused.error, 'a blind door refuses the see call');
        assert.match(refused.error.message, /no eyes/);

        const s = createRemoteHandler(new DoorClient({ url: sightedDoor.url }));
        const shot = await s({ jsonrpc: '2.0', id: 8, method: 'see', params: {} });
        assert.equal(shot.result.ok, true);
        assert.equal(shot.result.path, '/tmp/frame.png');
        const list = await s({ jsonrpc: '2.0', id: 9, method: 'tools/list', params: {} });
        assert.ok(list.result.tools.some((t) => /see/.test(t.name)), 'a sighted door advertises the eyes');
    } finally {
        await blindDoor.close();
        await sightedDoor.close();
    }
});

test('a rows door with eyes keeps them: the see tool survives the fold', async () => {
    // Rows carry the surface; `canSee` carries the eyes. A fold that dropped
    // either would leave the agent lane blind on exactly the door that
    // describes the most surface (N22, N29, N32).
    const door = await startRaw((req) => {
        if (req.url.startsWith('/observe')) {
            return { body: { ok: true, surface: 'hud', canSee: true, rows: [
                { id: 'ui:HUD/Start', kind: 'button', role: 'button', name: 'Start game', actions: ['activate'] },
            ] } };
        }
        if (req.url.startsWith('/see')) return { body: { ok: true, path: '/tmp/frame.png', bytes: 64 } };
        return { body: { ok: true } };
    });
    try {
        const client = new DoorClient({ url: door.url });
        // The brain-facing catalog (the vant lane) must see the eyes too, not
        // only the JSON-RPC tool list: they are two doors onto one surface.
        const cat = await client.catalog();
        assert.equal(cat.ok, true);
        assert.ok(cat.tools.some((t) => /see/.test(t.name)), JSON.stringify(cat.tools));
        const handle = createRemoteHandler(client);
        const list = await handle({ jsonrpc: '2.0', id: 40, method: 'tools/list', params: {} });
        assert.ok(list.result.tools.some((t) => /see/.test(t.name)), JSON.stringify(list.result.tools));
        const shot = await handle({ jsonrpc: '2.0', id: 41, method: 'see', params: {} });
        assert.equal(shot.result.ok, true);
        assert.equal(shot.result.path, '/tmp/frame.png');
    } finally {
        await door.close();
    }
});

test('a dead door answers a named error, never a throw', async () => {
    const handle = createRemoteHandler(new DoorClient({ url: 'http://127.0.0.1:1' }));
    const res = await handle({ jsonrpc: '2.0', id: 10, method: 'tools/list', params: {} });
    assert.ok(res.error);
    assert.match(res.error.message, /unreachable/);
    const ev = await handle({ jsonrpc: '2.0', id: 11, method: 'events', params: {} });
    assert.ok(ev.error);
});

test('an unknown method is a JSON-RPC method-not-found', async () => {
    const { bridge } = demoBridge();
    const door = await startDoor(bridge);
    try {
        const handle = createRemoteHandler(new DoorClient({ url: door.url }));
        const res = await handle({ jsonrpc: '2.0', id: 12, method: 'frobnicate', params: {} });
        assert.equal(res.error.code, -32601);
    } finally {
        await door.close();
    }
});

test('runStdio reads NDJSON and writes NDJSON (one answer per line)', async () => {
    const { bridge, state } = demoBridge();
    const door = await startDoor(bridge);
    try {
        const out = sink();
        const input = Readable.from([
            JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }) + '\n',
            JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }) + '\n',
            'not json\n',
            JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: toolName('ui:start'), arguments: {} } }),
        ]);
        const code = await runStdio({ client: new DoorClient({ url: door.url }), input, output: out.stream });
        assert.equal(code, 0);
        const lines = out.lines();
        assert.equal(lines.length, 4);
        assert.equal(lines[0].result.serverInfo.version !== undefined, true);
        assert.ok(lines[1].result.tools.length >= 2);
        assert.equal(lines[2].error.code, -32700, 'a malformed line is a parse error');
        assert.equal(lines[3].result.isError, false, 'the final line without a trailing newline still answers');
        assert.equal(state.started, true);
    } finally {
        await door.close();
    }
});

test('a world door folds through mapNodes (the synmergia shape)', async () => {
    // A door that serves its OWN snapshot (a flat action list), not SPEC nodes.
    const door = await startRaw((req) => {
        if (req.url.startsWith('/observe')) {
            return { body: { ok: true, scene: 'Login', in_world: false, canSee: false, actions: [
                { id: 'ui:Login/Form/User', kind: 'lineedit', action: 'Username', disabled: false, value: '' },
                { id: 'ui:Login/Form/Go', kind: 'button', action: 'Log in', disabled: false },
            ] } };
        }
        return { body: { ok: true } };
    });
    try {
        const client = new DoorClient({ url: door.url, mapNodes: doorNodes });
        const handle = createRemoteHandler(client);
        const list = await handle({ jsonrpc: '2.0', id: 20, method: 'tools/list', params: {} });
        assert.ok(list.result.tools.some((t) => t._handle === 'ui:Login/Form/Go'));
        const obs = await handle({ jsonrpc: '2.0', id: 21, method: 'observe', params: {} });
        assert.ok(obs.result.nodes.some((n) => n.id === 'ui:Login/Form/User'));
    } finally {
        await door.close();
    }
});

test('a rows door is folded for MCP, no mapNodes needed (N32)', async () => {
    // A v1.5 door describes its whole surface as flat rows. The sidecar used
    // to answer "the door served no nodes", so an agent could not see a door
    // that served the BETTER surface (static labels + live regions included).
    const door = await startRaw((req) => {
        if (req.url.startsWith('/observe')) {
            return { body: { ok: true, surface: 'hud', canSee: false, rows: [
                { id: 'ui:HUD/Start', kind: 'button', role: 'button', name: 'Start game', actions: ['activate'] },
                { id: 'ui:HUD/Status', kind: 'label', role: 'status', name: 'You are dead', live: true },
            ] } };
        }
        return { body: { ok: true } };
    });
    try {
        const client = new DoorClient({ url: door.url });
        const handle = createRemoteHandler(client);
        const list = await handle({ jsonrpc: '2.0', id: 30, method: 'tools/list', params: {} });
        assert.ok(list.result.tools.some((t) => t._handle === 'ui:HUD/Start'), JSON.stringify(list.result));
        const obs = await handle({ jsonrpc: '2.0', id: 31, method: 'observe', params: {} });
        assert.ok(obs.result.nodes.some((n) => n.id === 'ui:HUD/Status' && n.role === 'status'));
    } finally {
        await door.close();
    }
});

test('the CLI serves a door on stdio (spawned, --map-nodes, --door)', async () => {
    const door = await startRaw((req) => {
        if (req.url.startsWith('/observe')) {
            return { body: { ok: true, scene: 'Login', in_world: false, canSee: false, actions: [
                { id: 'ui:Login/Go', kind: 'button', action: 'Log in', disabled: false },
            ] } };
        }
        return { body: { ok: true } };
    });
    try {
        const input = [
            JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }),
            JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }),
        ].join('\n') + '\n';
        // spawn (not spawnSync): the fixture door lives in THIS process, so a
        // blocking spawn would deadlock the server the child is calling.
        const child = spawn(process.execPath, [
            BIN, 'mcp', '--door', door.url, '--map-nodes', path.join(ROOT, 'lib', 'adapters', 'synmergia.mjs'),
        ], { stdio: ['pipe', 'pipe', 'pipe'] });
        let stdout = '';
        let stderr = '';
        child.stdout.on('data', (d) => { stdout += d; });
        child.stderr.on('data', (d) => { stderr += d; });
        child.stdin.end(input);
        const code = await new Promise((resolve) => child.on('close', resolve));
        assert.equal(code, 0, stderr);
        const lines = stdout.split('\n').filter(Boolean).map((l) => JSON.parse(l));
        assert.equal(lines.length, 2);
        assert.equal(lines[0].result.serverInfo.name, 'gamestruct:door');
        assert.ok(lines[1].result.tools.some((t) => t._handle === 'ui:Login/Go'));
    } finally {
        await door.close();
    }
});

test('the CLI takes the door token from GAMESTRUCT_TOKEN, not only argv', async () => {
    const { bridge } = demoBridge();
    const door = await startDoor(bridge, { token: 'sekret' });
    try {
        const child = spawn(process.execPath, [BIN, 'mcp', '--door', door.url], {
            stdio: ['pipe', 'pipe', 'pipe'],
            env: { ...process.env, GAMESTRUCT_TOKEN: 'sekret' },
        });
        let stdout = '';
        let stderr = '';
        child.stdout.on('data', (d) => { stdout += d; });
        child.stderr.on('data', (d) => { stderr += d; });
        child.stdin.end(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }) + '\n');
        const code = await new Promise((resolve) => child.on('close', resolve));
        assert.equal(code, 0, stderr);
        const line = JSON.parse(stdout.split('\n').filter(Boolean)[0]);
        assert.ok(line.result.tools.length > 0, 'a token from the environment authenticates the door');
    } finally {
        await door.close();
    }
});

test('the CLI refuses a value flag with no value (exit 2, named)', () => {
    const res = spawnSync(process.execPath, [BIN, 'mcp', '--door', 'http://127.0.0.1:1', '--token'],
        { input: '', encoding: 'utf8', timeout: 30000 });
    assert.equal(res.status, 2);
    assert.match(res.stderr, /--token needs a value/);
});

test('the CLI refuses an unreachable door at startup (exit 2)', async () => {
    const res = spawnSync(process.execPath, [BIN, 'mcp', '--door', 'http://127.0.0.1:1'], { input: '', encoding: 'utf8', timeout: 30000 });
    assert.equal(res.status, 2);
    assert.match(res.stderr, /unreachable at startup/);
});
