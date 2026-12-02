// tests/qc-edges.test.mjs — the adversarial round: every case here is a bug
// that the first pass shipped (or a claim it made that was not true).
//
// A test that only exercises the happy path is a press release. These are the
// edges: ordering, cycles, hostile keys, duplicate handles, a predicate that
// throws, a notification with no id, a URL that is not an image.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable, Writable } from 'node:stream';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { rowsToTree, buildSurface, treeFromNodes } from '../lib/surface.mjs';
import { Bridge } from '../lib/bridge.mjs';
import { ROLES, ACTIONS, defaultAction } from '../lib/roles.mjs';
import { runStdio } from '../lib/mcp-stdio.mjs';
import { predicateKeys } from '../lib/predicates.mjs';
import { audit } from '../lib/profiles/human.mjs';
import { toolCatalog } from '../lib/profiles/agent.mjs';
import { GODOT_KINDS } from '../lib/presets/godot.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BIN = path.join(ROOT, 'bin', 'gamestruct.mjs');

// ---- the fold: ordering, cycles, hostile keys -----------------------------

test('fold: a parent row listed AFTER its child keeps its role and name', () => {
    const tree = rowsToTree([
        { id: 'ui:menu/start', kind: 'button', name: 'Start' },
        { id: 'ui:menu', kind: 'panel', name: 'Main menu' },
    ], { roleMap: GODOT_KINDS });
    const menu = tree.get('ui:menu');
    assert.equal(menu.role, ROLES.GROUP, 'the real panel wins over the minted placeholder');
    assert.equal(menu.name, 'Main menu');
    assert.equal(tree.get('ui:menu/start').parent, 'ui:menu');
});

test('fold: a parent cycle keeps every row reachable from the root', () => {
    const tree = rowsToTree([
        { id: 'ui:a', kind: 'button', name: 'A', parent: 'ui:b' },
        { id: 'ui:b', kind: 'button', name: 'B', parent: 'ui:a' },
    ], { roleMap: GODOT_KINDS });
    const ids = tree.list().map((n) => n.id).sort();
    assert.deepEqual(ids, ['root', 'ui:a', 'ui:b']);
    assert.equal(tree.get('ui:a').actions.length, 1, 'a cyclic row is still operable');
});

test('fold: a self-parent attaches to the root instead of vanishing', () => {
    const tree = rowsToTree([{ id: 'ui:a', kind: 'button', name: 'A', parent: 'ui:a' }], { roleMap: GODOT_KINDS });
    assert.equal(tree.get('ui:a').parent, 'root');
});

test('fold: a prototype key is not a role (kind "constructor" -> button)', () => {
    const tree = rowsToTree([{ id: 'ui:x', kind: 'constructor', name: 'X' }]);
    const node = tree.get('ui:x');
    assert.equal(node.role, ROLES.BUTTON);
    assert.equal(typeof node.role, 'string');
    assert.deepEqual(node.actions, [ACTIONS.ACTIVATE]);
    assert.equal(node.meta.kindMapped, false, 'the guess is recorded');
});

test('roles: defaultAction("constructor") is a verb, not Object', () => {
    assert.equal(defaultAction('constructor'), ACTIONS.ACTIVATE);
    assert.equal(defaultAction('__proto__'), ACTIONS.ACTIVATE);
});

test('fold: an unnamed row stays unnamed and the audit flags it', () => {
    const tree = rowsToTree([{ id: 'ui:start', kind: 'button' }]);
    assert.equal(tree.get('ui:start').name, '', 'the raw id is not a name');
    const res = audit({ tree });
    assert.ok(res.problems.some((p) => p.id === 'ui:start' && /no accessible name/.test(p.problem)));
});

test('fold: a minted ancestor is unnamed and marked synthetic', () => {
    const tree = rowsToTree([{ id: 'ui:MainMenu/MenuButtons/Start', kind: 'button', name: 'Start' }]);
    const group = tree.get('ui:MainMenu/MenuButtons');
    assert.equal(group.name, '', 'the contract does not invent speech from an identifier');
    assert.equal(group.meta.synthetic, true);
    assert.equal(group.meta.segment, 'MenuButtons');
});

test('fold: a mapped kind is not marked as a guess', () => {
    const tree = rowsToTree([{ id: 'ui:x', kind: 'button', name: 'X' }], { roleMap: GODOT_KINDS });
    assert.equal(tree.get('ui:x').meta.kindMapped, undefined);
});

// ---- node lists -----------------------------------------------------------

test('nodes: a duplicate handle is skipped, never thrown', () => {
    const tree = treeFromNodes([
        { id: 'a', role: ROLES.REGION },
        { id: 'a', role: ROLES.BUTTON, name: 'Second' },
        { id: 'b', role: ROLES.BUTTON, name: 'B' },
    ]);
    assert.equal(tree.get('a').role, ROLES.REGION, 'first wins');
    assert.equal(tree.get('b').parent, 'a');
});

// ---- the surface is a view when it has no act -----------------------------

test('surface: without act it is read-only, so the catalog advertises nothing', () => {
    const bridge = buildSurface({ rows: [{ id: 'ui:a', kind: 'button', name: 'A' }], roleMap: GODOT_KINDS });
    assert.equal(toolCatalog(bridge).length, 0, 'no phantom tools');
    assert.equal(bridge.act('ui:a').ok, false);
});

// ---- mcp over stdio: protocol edges --------------------------------------

function stdioClient(nodes) {
    return {
        observe: async () => ({ ok: true, nodes }),
        act: async () => ({ ok: true }),
        events: async () => ({ ok: true, frame: 0, events: [] }),
        canSee: null,
        mapNodes: null,
    };
}

async function runLines(client, lines) {
    let text = '';
    const output = new Writable({ write(chunk, enc, cb) { text += chunk.toString(); cb(); } });
    const code = await runStdio({ client, input: Readable.from(lines), output });
    return { code, replies: text.trim() ? text.trim().split('\n').map((l) => JSON.parse(l)) : [] };
}

test('mcp: a notification gets no reply; a bad line is -32700; an array is -32600', async () => {
    const { code, replies } = await runLines(stdioClient([{ id: 'ui:a', role: 'button', name: 'A', actions: ['activate'] }]), [
        '{"jsonrpc":"2.0","method":"notifications/initialized"}\n',
        '{"jsonrpc":"2.0","id":1,"method":"initialize"}\n',
        'not json\n',
        '[1,2,3]\n',
    ]);
    assert.equal(code, 0);
    assert.equal(replies.length, 3, 'the notification is silent');
    assert.equal(replies[0].id, 1);
    assert.equal(replies[1].error.code, -32700);
    assert.equal(replies[2].error.code, -32600);
});

test('mcp: a node mapper that throws answers an error and the stream continues', async () => {
    const client = stdioClient([]);
    client.mapNodes = () => { throw new Error('mapper exploded'); };
    const { replies } = await runLines(client, [
        '{"jsonrpc":"2.0","id":1,"method":"tools/list"}\n',
        '{"jsonrpc":"2.0","id":2,"method":"initialize"}\n',
    ]);
    assert.equal(replies[0].error.code, -32000);
    assert.match(replies[0].error.message, /mapper exploded/);
    assert.equal(replies[1].result.protocolVersion, '2024-11-05', 'the stream survived');
});

test('mcp: a door that serves duplicate nodes is served, not crashed', async () => {
    const { replies } = await runLines(stdioClient([
        { id: 'a', role: 'region' },
        { id: 'a', role: 'button', name: 'Dup', actions: ['activate'] },
    ]), ['{"jsonrpc":"2.0","id":1,"method":"tools/list"}\n']);
    assert.equal(replies[0].error, undefined);
});

test("mcp: a door's own scalar fields travel through observe (a world predicate stays meaningful)", async () => {
    const client = stdioClient([{ id: 'ui:a', role: 'button', name: 'A', actions: ['activate'] }]);
    client.observe = async () => ({ ok: true, in_world: true, scene: 'demo', nodes: [{ id: 'ui:a', role: 'button', name: 'A', actions: ['activate'] }] });
    const { replies } = await runLines(client, ['{"jsonrpc":"2.0","id":1,"method":"observe"}\n']);
    assert.equal(replies[0].result.in_world, true);
    assert.equal(replies[0].result.scene, 'demo');
    assert.ok(replies[0].result.predicates.includes('in_world'), 'the advertisement follows the merged snapshot');
});

// ---- the approval gate ----------------------------------------------------

test('approval: pending() hands out copies, a decision carries its summary, and a handler cannot rewrite the ring', () => {
    const bridge = new Bridge({ name: 'x' });
    bridge.park({ token: 't', handle: 'ui:trade', verb: 'activate', summary: 'Trade 3 iron?' });
    const queue = bridge.pending();
    queue[0].token = 'hacked';
    assert.equal(bridge.pending()[0].token, 't', 'the store is not the caller’s');

    bridge.onApproval((detail) => { detail.token = 'mutated'; return 'ok'; });
    const decided = bridge.approve('t', { by: 'cairn' });
    assert.equal(decided.summary, 'Trade 3 iron?');
    assert.equal(bridge.events(-1).events.at(-1).detail.token, 't', 'the ring kept its own copy');
});

// ---- waitFor: a predicate is not trusted ---------------------------------

test('waitFor: a throwing predicate is a refusal, not a crash or a rejection', async () => {
    const bridge = new Bridge({ name: 'x' });
    const res = await bridge.waitFor(() => { throw new Error('pred boom'); }, 50);
    assert.equal(res.ok, false);
    assert.match(res.reason, /pred boom/);
});

test('waitFor: an async predicate is awaited (a promise is not a false success)', async () => {
    const bridge = new Bridge({ name: 'x' });
    const never = await bridge.waitFor(async () => false, 60);
    assert.equal(never.ok, false, 'a resolved-false promise must not read as true');
    assert.equal(never.reason, 'timeout');

    const now = await bridge.waitFor(async () => true, 500);
    assert.equal(now.ok, true);

    const rejects = await bridge.waitFor(async () => { throw new Error('async boom'); }, 500);
    assert.equal(rejects.ok, false);
    assert.match(rejects.reason, /async boom/);
});

// ---- the eyes: a url must be an image ------------------------------------

test('see: a script URL is refused; blob and https are lawful', async () => {
    const seeWith = (url) => new Bridge({ name: 'x', see: async () => ({ ok: true, url }) }).see();
    assert.equal((await seeWith('javascript:alert(1)')).ok, false);
    assert.equal((await seeWith('vbscript:msgbox')).ok, false);
    assert.equal((await seeWith('blob:http://127.0.0.1:9/1')).ok, true);
    assert.equal((await seeWith('https://example.test/frame.png')).ok, true);
});

// ---- the advertisement is honest -----------------------------------------

test('predicates: the advertisement excludes fields a shallow match cannot satisfy', () => {
    const keys = predicateKeys({ ok: true, surface: 'x', nodes: [], meta: {}, frame: 3 });
    assert.ok(keys.includes('surface'));
    assert.ok(keys.includes('frame'));
    assert.ok(!keys.includes('nodes'), 'an array is reference-compared, so it is not a predicate');
    assert.ok(!keys.includes('meta'));
});

// ---- the CLI: an IO failure is a message, not a stack trace ---------------

test('bundle-embedded: an unwritable --out is a clean exit 2', () => {
    const out = path.join(os.tmpdir(), 'gs-no-such-dir-' + process.pid, 'x.js');
    const res = spawnSync(process.execPath, [BIN, 'bundle-embedded', '--out', out], { encoding: 'utf8', timeout: 30000 });
    assert.equal(res.status, 2);
    assert.match(res.stderr, /bundle-embedded: cannot write/);
    assert.ok(!/\n\s+at /.test(res.stderr), 'no stack trace');
});

// ---- parity over the wire: one tree, both lanes, no divergence ------------

test('parity: a folded door serves the SAME actionable set to both lanes over HTTP', async () => {
    const http = await import('node:http');
    const { createHandler } = await import('../lib/bindings/http.mjs');
    const { DoorClient } = await import('../lib/adapters/vant.mjs');
    const { render } = await import('../lib/profiles/human.mjs');

    const bridge = buildSurface({
        name: 'parity',
        roleMap: GODOT_KINDS,
        rows: [
            { id: 'ui:MainMenu/MenuButtons/Start', kind: 'button', name: 'Start game' },
            { id: 'ui:MainMenu/MenuButtons/Quit', kind: 'button', name: 'Quit' },
            { id: 'ui:HUD/Health', kind: 'progressbar', name: 'Health', value: 80, max: 100 },
            { id: 'ui:HUD/Name', kind: 'lineedit', name: 'Character name', value: 'Rook' },
        ],
        act: (id) => ({ ok: true, id }),
    });

    const handler = createHandler(bridge);
    const server = http.createServer(async (req, res) => {
        let body = '';
        for await (const chunk of req) body += chunk;
        const out = await handler({ method: req.method, url: req.url, headers: req.headers, body });
        res.writeHead(out.status, { 'content-type': 'application/json' });
        res.end(typeof out.body === 'string' ? out.body : JSON.stringify(out.body));
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const url = 'http://127.0.0.1:' + server.address().port;

    try {
        const client = new DoorClient({ url });
        const snap = await client.observe();
        const wireActionable = snap.nodes.filter((n) => n.actions.length).map((n) => n.id).sort();
        const localActionable = bridge.tree.list().filter((n) => n.actions.length).map((n) => n.id).sort();
        const focusOrder = render(bridge).focusOrder.slice().sort();
        const tools = toolCatalog(bridge).map((t) => t._handle).sort();

        assert.deepEqual(wireActionable, localActionable, 'the wire sees what the bridge sees');
        assert.deepEqual(focusOrder, localActionable, 'the human lane can reach every action');
        assert.deepEqual(tools, localActionable, 'the agent lane can reach every action');

        assert.equal(audit(bridge).ok, true, 'the folded surface is audit-clean');
        assert.equal((await client.waitFor({ handle_present: 'ui:MainMenu/MenuButtons/Start' }, 500)).ok, true);
        assert.equal((await client.act('ui:MainMenu/MenuButtons/Start')).ok, true);
        assert.equal((await client.waitFor({ nonsense: 1 }, 120)).ok, false, 'a typo times out honestly');
    } finally {
        server.closeAllConnections();
        await new Promise((resolve) => server.close(resolve));
    }
});
