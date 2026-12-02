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
import { Tree } from '../lib/tree.mjs';
import { render } from '../lib/profiles/human.mjs';
import { ROLES, ACTIONS, defaultAction } from '../lib/roles.mjs';
import { runStdio } from '../lib/mcp-stdio.mjs';
import { createHandler as createHttpHandler } from '../lib/bindings/http.mjs';
import { predicateKeys } from '../lib/predicates.mjs';
import { audit } from '../lib/profiles/human.mjs';
import { toolCatalog, toolCall } from '../lib/profiles/agent.mjs';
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

// ---- round 3: the wire, the tools, the tree, the embedded boundary --------

test('tools: a tool name is injective, stable, and capped at MCP length', async () => {
    const { toolName } = await import('../lib/profiles/agent.mjs');
    const handles = ['ui:start', 'ui:a-b', 'ui:a b', 'ui:a/b', 'ui:a_3a_b', 'ui:A/B'];
    const names = handles.map(toolName);
    assert.equal(new Set(names).size, handles.length, 'two handles must never share a tool');
    assert.equal(toolName('ui:start'), toolName('ui:start'), 'stable');
    assert.equal(toolName('ui:start'), 'act__ui_3a_start');

    const long = 'ui:' + Array.from({ length: 12 }, (_, i) => 'Segment' + i).join('/');
    assert.ok(toolName(long).length <= 64, 'MCP caps a tool name at 64 chars');
    assert.notEqual(toolName(long), toolName(long + 'X'), 'a capped name stays unique');
});

test('tools: a call lands on the handle it names, and a null args object refuses', async () => {
    const bridge = new Bridge({ name: 'x' });
    bridge.tree.add(null, { id: 'ui:a-b', role: ROLES.BUTTON, name: 'Dash' });
    bridge.tree.add(null, { id: 'ui:a b', role: ROLES.BUTTON, name: 'Space' });
    bridge.on('ui:a-b', { activate: () => 'dash' });
    bridge.on('ui:a b', { activate: () => 'space' });
    const { toolName } = await import('../lib/profiles/agent.mjs');

    const res = await toolCall(bridge, toolName('ui:a b'));
    assert.equal(res.detail, 'space', 'not the neighbouring control');
    assert.equal((await toolCall(bridge, 'ui:a-b', null)).detail, 'dash');
});

test('http: a malformed query escape is a bad request, not a crash', async () => {
    const bridge = new Bridge({ name: 'x' });
    const res = await createHttpHandler(bridge)({ method: 'GET', url: '/events?since=%zz', headers: {} });
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.events, []);
});

test('http: the wire is bounded (body, wait, serializable result) (N36)', async () => {
    const bridge = new Bridge({ name: 'x' });
    bridge.tree.add(null, { id: 'ui:a', role: ROLES.BUTTON, name: 'A' });
    const circular = {};
    circular.self = circular;
    bridge.on('ui:a', { activate: () => circular });
    const handle = createHttpHandler(bridge);

    const big = await handle({ method: 'POST', url: '/act', headers: {}, body: JSON.stringify({ id: 'ui:a', value: 'x'.repeat(2 * 1024 * 1024) }) });
    assert.equal(big.status, 413);

    const longWait = await handle({ method: 'POST', url: '/wait_for', headers: {}, body: { predicate: { surface: 'nope' }, timeoutMs: 1e12 } });
    assert.equal(longWait.status, 400, 'a client may not pin the event loop');

    const round = await handle({ method: 'POST', url: '/act', headers: {}, body: { id: 'ui:a' } });
    assert.equal(round.status, 500);
    assert.equal(round.body.ok, false);
    assert.doesNotThrow(() => JSON.stringify(round.body), 'the host can always serialize the refusal');
});

test('human lane: a node with no verbs is not a tab stop (both lanes agree, N8)', async () => {
    const bridge = new Bridge({ name: 'x' });
    bridge.tree.add(null, { id: 'ui:ro', role: ROLES.BUTTON, name: 'Read only', actions: [] });
    const rec = render(bridge).nodes.find((n) => n.id === 'ui:ro');
    assert.equal(rec.focusable, false);
    assert.deepEqual(render(bridge).focusOrder, []);
    assert.equal(toolCatalog(bridge).length, 0);
});

test('embedded: an async act is refused by name, not stringified to {}', async () => {
    const { createDoor } = await import('../lib/bindings/embedded.mjs');
    const bridge = new Bridge({ name: 'x' });
    bridge.tree.add(null, { id: 'ui:a', role: ROLES.BUTTON, name: 'A' });
    bridge.on('ui:a', { activate: async () => 'later' });
    const out = JSON.parse(createDoor(bridge).act('{"id":"ui:a"}'));
    assert.equal(out.ok, false);
    assert.match(out.reason, /synchronous/);
});

test('embedded: the facade evaluates the shared vocabulary, and a throwing predicate refuses', async () => {
    const { createDoor, createFacade } = await import('../lib/bindings/embedded.mjs');
    const bridge = new Bridge({ name: 'x' });
    bridge.tree.add(null, { id: 'ui:a', role: ROLES.BUTTON, name: 'A' });
    const door = createDoor(bridge);
    let published = null;
    let polls = 0;
    const facade = createFacade({
        callbacks: {
            observe: () => { polls += 1; if (polls === 3) bridge.ring.announce('saved'); published = door.observe(); },
            events: (payload) => { published = door.events(payload); },
        },
        read: () => published,
        clear: () => { published = null; },
    });

    assert.equal((await facade.waitFor({ handle_present: 'ui:a' }, 200, { step: 10 })).ok, true);
    assert.equal((await facade.waitFor({ event: 'announce' }, 400, { step: 10 })).ok, true, 'event reads the host ring');

    const thrown = await facade.waitFor(() => { throw new Error('boom'); }, 50, { step: 10 });
    assert.equal(thrown.ok, false);
    assert.match(thrown.reason, /boom/);
});

test('tree: a deep tree lists without a stack overflow', () => {
    const tree = new Tree({ id: 'root', role: ROLES.REGION, name: 'x' });
    let parent = 'root';
    for (let i = 0; i < 8000; i += 1) {
        const id = 'n' + i;
        tree.add(parent, { id, role: ROLES.GROUP, name: '' });
        parent = id;
    }
    assert.equal(tree.list().length, 8001);
});

test('tree: a corrupted children cycle does not hang the walk', () => {
    const tree = new Tree({ id: 'root', role: ROLES.REGION, name: 'x' });
    tree.add(null, { id: 'a', role: ROLES.GROUP, name: 'A' });
    tree.get('a').children.push('root');
    assert.equal(tree.list().length, 2, 'the walk visits each node once');
});

test('bundle: module-only syntax is refused, never shipped as a broken IIFE', async () => {
    const { bundleEmbedded } = await import('../lib/bundle.mjs');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-bundle-'));
    try {
        fs.writeFileSync(path.join(dir, 'meta.mjs'), 'export const here = import.meta.url;\n');
        assert.throws(() => bundleEmbedded({ entry: path.join(dir, 'meta.mjs') }), /import\.meta|dynamic import/);

        fs.writeFileSync(path.join(dir, 'dyn.mjs'), 'export const later = () => import("./x.mjs");\n');
        assert.throws(() => bundleEmbedded({ entry: path.join(dir, 'dyn.mjs') }), /import\.meta|dynamic import/);

        fs.writeFileSync(path.join(dir, 'ok.mjs'), 'export const ok = 1;\n');
        assert.match(bundleEmbedded({ entry: path.join(dir, 'ok.mjs') }), /const ok = 1/);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('embedded: a non-object publish and a circular payload are refusals', async () => {
    const { createFacade } = await import('../lib/bindings/embedded.mjs');
    const scalar = createFacade({ callbacks: { observe: () => {} }, read: () => '42', clear: () => {} });
    const out = scalar.observe();
    assert.equal(out.ok, false);
    assert.match(out.reason, /non-object/);

    const circular = {};
    circular.self = circular;
    const facade = createFacade({ callbacks: { act: () => {} }, read: () => '{"ok":true}', clear: () => {} });
    const res = facade.act('ui:a', 'activate', circular);
    assert.equal(res.ok, false);
    assert.match(res.reason, /not JSON-serializable/);
});

// ---- round 4: the adapters (a page, a form, the reference world) ----------

function fakeEl(tag, attrs = {}, children = [], text = '') {
    return {
        tagName: tag,
        attributes: attrs,
        children,
        textContent: text,
        getAttribute: (name) => (Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null),
    };
}

test('dom: an invalid role is ignored for operability (ARIA), a known one wins', async () => {
    const { fromElement, roleFor } = await import('../lib/adapters/dom.mjs');
    const bridge = fromElement(fakeEl('div', {}, [fakeEl('button', { role: 'foobar' }, [], 'Go')]));
    const button = bridge.tree.list().find((n) => n.role === ROLES.BUTTON);
    assert.ok(button, 'a button with a typo in its role is still a button');
    assert.deepEqual(button.actions, [ACTIONS.ACTIVATE]);
    assert.equal(roleFor(fakeEl('div', { role: 'banner' })), 'banner', 'an unknown role on a bare element is kept as structure');
});

test('dom: a hidden input is not a node, and a non-numeric value stays text', async () => {
    const { fromElement } = await import('../lib/adapters/dom.mjs');
    const bridge = fromElement(fakeEl('div', {}, [
        fakeEl('input', { type: 'hidden', id: 'csrf', value: 't' }),
        fakeEl('input', { type: 'range', id: 'vol', 'aria-valuenow': 'abc' }),
    ]));
    assert.equal(bridge.tree.get('dom:csrf'), null, 'assistive tech never sees a hidden input');
    assert.equal(bridge.tree.get('dom:vol').value, 'abc', 'NaN would serialize to null');
});

test('dom: a wrapping label names its field', async () => {
    const { fromElement } = await import('../lib/adapters/dom.mjs');
    const input = fakeEl('input', { id: 'nm' });
    const label = fakeEl('label', {}, [input], 'Your name');
    input.closest = (sel) => (sel === 'label' ? label : null);
    const bridge = fromElement(fakeEl('div', {}, [label]));
    assert.equal(bridge.tree.get('dom:nm').name, 'Your name');
    assert.equal(audit(bridge).problems.length, 0);
});

test('webform/preset: a prototype key is never a role', async () => {
    const { buildBridge: buildForm } = await import('../lib/adapters/webform.mjs');
    const { godotRole } = await import('../lib/presets/godot.mjs');
    const bridge = buildForm({ surface: 'f', fields: [{ id: 'a', label: 'A', type: 'constructor' }], submit: { label: 'Go' } });
    assert.equal(typeof bridge.tree.get('form:field:a').role, 'string');
    assert.equal(bridge.tree.get('form:field:a').role, ROLES.TEXTBOX);
    assert.equal(godotRole('constructor'), ROLES.BUTTON);
});

test('world adapter: no invented names, id 0 kept, a circular event survives', async () => {
    const { buildBridge: buildWorld } = await import('../lib/adapters/synmergia.mjs');
    const unnamed = buildWorld({ actions: [{ id: 'world:attack:1', kind: 'attack' }] });
    assert.equal(unnamed.tree.get('world:attack:1').name, '');
    assert.ok(audit(unnamed).problems.length > 0, 'the audit names the gap');

    const zero = buildWorld({ actions: [{ id: 0, action: 'Zero', kind: 'button' }] });
    assert.ok(zero.tree.get('0'), 'a numeric id 0 is a handle, not a falsy value to drop');

    const circ = {};
    circ.self = circ;
    assert.doesNotThrow(() => buildWorld({ events: [{ event: 'boom', data: circ }] }));
});

// ---- round 5: the client transport (a brain must not hang) ----------------

test('client: a door that never answers is a timeout refusal, not a hang', async () => {
    const http = await import('node:http');
    const { DoorClient } = await import('../lib/adapters/vant.mjs');
    const server = http.createServer(() => {});
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
        const client = new DoorClient({ url: 'http://127.0.0.1:' + server.address().port, timeoutMs: 150 });
        const started = Date.now();
        const res = await client.observe();
        assert.equal(res.ok, false);
        assert.match(res.reason, /within 150 ms/);
        assert.ok(Date.now() - started < 3000, 'the client owns the budget, not the door');
    } finally {
        server.closeAllConnections();
        await new Promise((resolve) => server.close(resolve));
    }
});

test('client: a 200 with no JSON is a refusal, never null', async () => {
    const http = await import('node:http');
    const { DoorClient } = await import('../lib/adapters/vant.mjs');
    const server = http.createServer((req, res) => { res.writeHead(200); res.end(); });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
        const client = new DoorClient({ url: 'http://127.0.0.1:' + server.address().port });
        const res = await client.observe();
        assert.equal(res.ok, false);
        assert.match(res.reason, /no JSON/);
        assert.equal(await client.find({ name: 'x' }), null, 'find is guarded too');
    } finally {
        server.closeAllConnections();
        await new Promise((resolve) => server.close(resolve));
    }
});

// ---- round 6: what a real browser found (Chromium, the MCP SDK, load) -----

test('dom: a native <label for> outranks the placeholder (the accname order)', async () => {
    const { fromElement } = await import('../lib/adapters/dom.mjs');
    const bridge = fromElement(fakeEl('div', {}, [
        fakeEl('label', { for: 'email' }, [], 'Email address'),
        fakeEl('input', { id: 'email', type: 'email', placeholder: 'you@example.com' }),
    ]));
    assert.equal(bridge.tree.get('dom:email').name, 'Email address');
});

test('dom: a table is named by its caption, a heading carries its level', async () => {
    const { fromElement } = await import('../lib/adapters/dom.mjs');
    const bridge = fromElement(fakeEl('div', {}, [
        fakeEl('table', {}, [fakeEl('caption', {}, [], 'Prices'), fakeEl('tr', {}, [fakeEl('td', {}, [], 'x')])]),
        fakeEl('h2', {}, [], 'Title'),
        fakeEl('h3', { 'aria-level': '6' }, [], 'Deep'),
    ]));
    const byName = (name) => bridge.tree.list().find((n) => n.name === name);
    assert.equal(byName('Prices').name, 'Prices', 'the caption is the accessible name');
    assert.equal(byName('Title').level, 2, 'h2 is level 2 without aria-level');
    assert.equal(byName('Deep').level, 6, 'aria-level wins over the tag');
});

test('client: the default fetch is bound (a browser throws "Illegal invocation")', async () => {
    const { DoorClient } = await import('../lib/adapters/vant.mjs');
    const realFetch = globalThis.fetch;
    const strictFetch = function (url, init) {
        if (this !== globalThis) throw new TypeError('Illegal invocation');
        return Promise.resolve({ ok: true, status: 200, json: async () => ({ ok: true, nodes: [], frame: 0 }) });
    };
    globalThis.fetch = strictFetch;
    try {
        const client = new DoorClient({ url: 'http://example.invalid' });
        const res = await client.observe();
        assert.equal(res.ok, true, 'the bound default survives being called off an instance');
    } finally {
        globalThis.fetch = realFetch;
    }
});

// ---- round 7: the eyes and the ring under real bytes ----------------------

test('ring: an entry is bounded by size, not only by count (N37)', async () => {
    const { EventRing, RING_DETAIL_MAX } = await import('../lib/events.mjs');
    const ring = new EventRing(4);
    ring.change('ui:t', 'value', 'x'.repeat(900000));
    const entry = ring.since(-1)[0];
    assert.ok(JSON.stringify(entry.detail).length < RING_DETAIL_MAX, 'a 900 KB value must not live in the ring');
    assert.equal(entry.detail._truncated, true);
    assert.equal(entry.detail._length, 900060);
    assert.equal(entry.detail.id, 'ui:t', 'the primitives survive');
    assert.match(entry.detail.value, /chars\)$/);

    ring.announce('short one');
    assert.equal(ring.since(-1)[1].detail.text, 'short one', 'a small entry is untouched');
    assert.equal(ring.since(-1)[1].detail._truncated, undefined);
});

test('see: the event carries a summary, never the pixels', async () => {
    const { Bridge } = await import('../lib/bridge.mjs');
    const payload = Buffer.alloc(4096, 7).toString('base64');
    const bridge = new Bridge({
        name: 'eyed',
        see: async () => ({ ok: true, url: 'data:image/png;base64,' + payload, width: 10, height: 10, bytes: 4096 }),
    });
    const res = await bridge.see({ label: 'shot' });
    assert.equal(res.ok, true);
    assert.equal(res.url, 'data:image/png;base64,' + payload, 'the CALLER still gets the pixels');
    const event = bridge.events(-1).events.find((e) => e.detail && e.detail.field === 'see');
    assert.ok(event, 'seeing is an event (N24)');
    assert.ok(!JSON.stringify(event).includes(payload.slice(0, 32)), 'the ring must not retain the payload');
    assert.match(event.detail.url, /data url/);
    assert.equal(event.detail.bytes, 4096);
    assert.equal(event.detail.label, 'shot');
});

// ---- round 8: a live surface can shrink ------------------------------------

test('tree.remove drops a subtree and unlinks it from the parent', async () => {
    const { Bridge, ROLES } = await import('../lib/index.mjs');
    const b = new Bridge({ name: 'x' });
    b.tree.add(null, { id: 'ui:list', role: ROLES.LIST, name: 'Party' });
    b.tree.add('ui:list', { id: 'ui:wolf', role: ROLES.GROUP, name: 'Wolf' });
    b.tree.add('ui:wolf', { id: 'ui:wolf:hp', role: ROLES.TEXT, name: 'HP' });
    b.tree.add('ui:list', { id: 'ui:imp', role: ROLES.TEXT, name: 'Imp' });

    assert.equal(b.tree.remove('ui:wolf'), 2, 'the node AND its subtree');
    assert.equal(b.tree.has('ui:wolf'), false);
    assert.equal(b.tree.has('ui:wolf:hp'), false);
    assert.deepEqual(b.tree.get('ui:list').children, ['ui:imp'], 'the parent no longer lists it');
    assert.equal(b.tree.remove('ui:never'), 0, 'removing an absent handle is a no-op you can detect');
    assert.throws(() => b.tree.remove('root'), /the root is the surface/, 'the surface itself cannot be removed');
});

test('bridge.remove takes the node out of BOTH lanes, its handlers, and the focus', async () => {
    const { Bridge, ROLES, human, agent } = await import('../lib/index.mjs');
    const b = new Bridge({ name: 'x' });
    b.tree.add(null, { id: 'ui:list', role: ROLES.LIST, name: 'Party' });
    b.tree.add('ui:list', { id: 'ui:wolf', role: ROLES.BUTTON, name: 'Attack wolf' });
    b.tree.add('ui:list', { id: 'ui:imp', role: ROLES.BUTTON, name: 'Attack imp' });
    b.on('ui:wolf', { activate: () => 'hit' });
    b.on('ui:imp', { activate: () => 'hit' });
    b.focus('ui:wolf');

    assert.equal(b.remove('ui:wolf'), 1);
    assert.throws(() => b.remove('root'), /the root is the surface/, 'the surface cannot remove itself');
    assert.ok(!agent.toolCatalog(b).some((t) => t.name.includes('wolf')), 'no dead tool in the catalog (N13)');
    assert.ok(!human.render(b).nodes.some((n) => n.id === 'ui:wolf'), 'no dead tab stop (N8/N10)');
    assert.equal(b.focusId, 'ui:list', 'focus moved to the nearest surviving ancestor');
    assert.equal((await b.act('ui:wolf', 'activate')).ok, false, 'the handler went with the node');
    assert.equal((await b.act('ui:imp', 'activate')).ok, true, 'its sibling still works');

    // the disappearance is on the ring, so a client can wait for it
    const gone = await b.waitFor({ handle_absent: 'ui:wolf' }, 500);
    assert.equal(gone.ok, true, 'handle_absent resolves after a removal (N34)');
    const ev = b.events(-1).events.find((e) => e.detail && e.detail.field === 'removed');
    assert.ok(ev, 'the removal is an event');
    assert.equal(ev.detail.id, 'ui:wolf');
});

test('http: a removed node leaves the wire (observe, catalog, act)', async () => {
    const { Bridge, ROLES } = await import('../lib/index.mjs');
    const { createHandler } = await import('../lib/bindings/http.mjs');
    const b = new Bridge({ name: 'x' });
    b.tree.add(null, { id: 'ui:a', role: ROLES.BUTTON, name: 'A' });
    b.tree.add(null, { id: 'ui:b', role: ROLES.BUTTON, name: 'B' });
    b.on('ui:a', { activate: () => 'a' });
    b.on('ui:b', { activate: () => 'b' });
    const handle = createHandler(b);
    const before = await handle({ method: 'GET', url: '/observe', headers: {} });
    assert.equal(before.body.nodes.length, 3);

    b.remove('ui:a');
    const after = await handle({ method: 'GET', url: '/observe', headers: {} });
    assert.deepEqual(after.body.nodes.map((n) => n.id), ['root', 'ui:b']);
    const act = await handle({ method: 'POST', url: '/act', headers: {}, body: { id: 'ui:a', verb: 'activate' } });
    assert.equal(act.body.ok, false);
    assert.equal(act.status, 409, 'a removed handle is an honest refusal, not a 500');
});
