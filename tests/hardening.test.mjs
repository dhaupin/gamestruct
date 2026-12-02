// tests/hardening.test.mjs — the 1.6.0 hardening round.
//
// Every case here is a defect found by reading the surfaces (not by running
// the happy path), confirmed with a probe against the shipped code, then
// pinned. The pattern is the same one the QC round used: a claim the code
// made about itself that was not true.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Readable, Writable } from 'node:stream';

import { Bridge } from '../lib/bridge.mjs';
import { Tree } from '../lib/tree.mjs';
import { EventRing, RING_DETAIL_MAX } from '../lib/events.mjs';
import { rowsToTree, buildSurface, treeFromNodes } from '../lib/surface.mjs';
import { createHandler as httpHandler } from '../lib/bindings/http.mjs';
import { createHandler as mcpHandler } from '../lib/bindings/mcp.mjs';
import { runStdio, MAX_LINE } from '../lib/mcp-stdio.mjs';
import { DoorClient, MAX_RESPONSE } from '../lib/adapters/vant.mjs';
import { eyestructSpot } from '../lib/adapters/eyestruct.mjs';
import { buildBridge } from '../lib/adapters/webform.mjs';
import { buildBridge as buildSynmergia } from '../lib/adapters/synmergia.mjs';
import { a11yDump, audit as humanAudit } from '../lib/profiles/human.mjs';
import { fromElement } from '../lib/adapters/dom.mjs';
import * as tui from '../lib/hosts/tui.mjs';
import { ROLES, ACTIONS } from '../lib/roles.mjs';

// ---- the removal cascade --------------------------------------------------

test('N9/N21: removing a subtree drops its handlers and its parked approvals', () => {
    const bridge = new Bridge({
        tree: new Tree({
            id: 'root',
            role: ROLES.REGION,
            children: [
                { id: 'ui:panel', role: ROLES.GROUP, name: 'Panel', children: [
                    { id: 'ui:panel/ok', role: ROLES.BUTTON, name: 'OK' },
                ] },
                { id: 'ui:other', role: ROLES.BUTTON, name: 'Other' },
            ],
        }),
    });
    bridge.on('ui:panel/ok', { activate: () => 'ok' });
    bridge.on('ui:other', { activate: () => 'other' });
    bridge.park({ token: 'a1', handle: 'ui:panel/ok', verb: 'activate' });
    bridge.park({ token: 'a2', handle: 'ui:other', verb: 'activate' });

    assert.equal(bridge.remove('ui:panel'), 2);
    // The doomed set is read BEFORE the prune: a node that is already gone has
    // no parent chain left to walk, so `_isDescendant` answered false for every
    // descendant and their handlers leaked for the life of the surface.
    assert.equal(bridge.isOperable('ui:panel/ok'), false, 'a removed descendant keeps no handler');
    assert.deepEqual(bridge.pending().map((p) => p.token), ['a2'], 'only the surviving approval stays pending');
    assert.equal(bridge.isOperable('ui:other'), true, 'a sibling keeps its handler');
});

// ---- the node list and the row list must agree ----------------------------

test('N9: a node list that OMITS actions gets its role verbs, exactly like the row fold', () => {
    const tree = treeFromNodes([
        { id: 'root', role: ROLES.REGION },
        { id: 'ui:go', role: ROLES.BUTTON, name: 'Go', parent: 'root' },
    ]);
    assert.deepEqual(tree.get('ui:go').actions, [ACTIONS.ACTIVATE], 'omitted -> derived (the Tree contract)');
    // An explicit empty array still means "this node has no verbs" (N8).
    const inert = treeFromNodes([
        { id: 'root', role: ROLES.REGION },
        { id: 'ui:ro', role: ROLES.BUTTON, name: 'Read only', parent: 'root', actions: [] },
    ]);
    assert.deepEqual(inert.get('ui:ro').actions, []);
    // The same node through the row fold agrees: one shape, two entrances.
    assert.deepEqual(rowsToTree([{ id: 'ui:go', role: ROLES.BUTTON, name: 'Go' }]).get('ui:go').actions, [ACTIONS.ACTIVATE]);
});

test('the documented `rows: () => [...]` thunk builds the surface (not an empty one)', () => {
    const bridge = buildSurface({
        rows: () => [{ id: 'ui:go', role: ROLES.BUTTON, name: 'Go' }],
        act: () => ({ ok: true }),
    });
    assert.equal(bridge.tree.size(), 2, 'root + the row');
    assert.equal(bridge.tree.get('ui:go').name, 'Go');
    assert.deepEqual(bridge.tree.get('ui:go').actions, [ACTIONS.ACTIVATE]);
});

// ---- the wire keeps the types it was given --------------------------------

test('N23: `?full=false` over a query string stays false (a query is text)', async () => {
    const seen = [];
    const bridge = new Bridge({
        tree: new Tree({ id: 'root', role: ROLES.REGION }),
        see: (o) => { seen.push(o); return { ok: true, path: '/tmp/f.png', bytes: 4 }; },
    });
    const handle = httpHandler(bridge);
    await handle({ method: 'GET', url: '/see?full=false', headers: {} });
    await handle({ method: 'GET', url: '/see?full=true', headers: {} });
    await handle({ method: 'GET', url: '/see', headers: {} });
    assert.equal(seen[0].full, false, '"false" is not a truthy view');
    assert.equal(seen[1].full, true);
    assert.equal('full' in seen[2], false, 'an absent flag stays absent');
});

test('N33: the MCP binding answers ping and never answers a notification', async () => {
    const bridge = new Bridge({ tree: new Tree({ id: 'root', role: ROLES.REGION }) });
    const handle = mcpHandler(bridge);
    assert.equal(await handle({ jsonrpc: '2.0', method: 'notifications/initialized' }), null, 'a notification gets no response');
    const pong = await handle({ jsonrpc: '2.0', id: 7, method: 'ping' });
    assert.equal(pong.id, 7);
    assert.deepEqual(pong.result, {});
    const list = await handle({ jsonrpc: '2.0', id: 8, method: 'tools/list' });
    assert.equal(Array.isArray(list.result.tools), true, 'the handshake still works after a notification');
});

test('N16: a token door still authenticates (constant-time compare, same answers)', async () => {
    const bridge = new Bridge({ tree: new Tree({ id: 'root', role: ROLES.REGION }) });
    const handle = httpHandler(bridge, { token: 's3cret' });
    assert.equal((await handle({ method: 'GET', url: '/observe', headers: {} })).status, 401);
    assert.equal((await handle({ method: 'GET', url: '/observe', headers: { authorization: 'Bearer nope' } })).status, 401);
    assert.equal((await handle({ method: 'GET', url: '/observe', headers: { authorization: 'Bearer s3cret' } })).status, 200);
    assert.equal((await handle({ method: 'GET', url: '/observe', headers: { 'x-api-key': 's3cret' } })).status, 200);
    assert.equal((await handle({ method: 'GET', url: '/health', headers: {} })).status, 200, 'health stays tokenless');
});

// ---- a snapshot is data, not a window ------------------------------------

test('observe() is a snapshot: mutating it cannot corrupt the surface', () => {
    const bridge = new Bridge({
        tree: new Tree({ id: 'root', role: ROLES.REGION, children: [{ id: 'ui:go', role: ROLES.BUTTON, name: 'Go' }] }),
        meta: { owner: 'cairn' },
    });
    const snap = bridge.observe();
    const node = snap.nodes.find((n) => n.id === 'ui:go');
    node.name = 'MUTATED';
    node.actions.push('set_value');
    node.children.push('ghost');
    node.meta.injected = true;
    snap.meta.owner = 'someone-else';
    snap.nodes.length = 0;

    assert.equal(bridge.tree.get('ui:go').name, 'Go');
    assert.deepEqual(bridge.tree.get('ui:go').actions, [ACTIONS.ACTIVATE]);
    assert.deepEqual(bridge.tree.get('ui:go').children, []);
    assert.equal(bridge.tree.get('ui:go').meta.injected, undefined);
    assert.equal(bridge.meta.owner, 'cairn');
});

test('observe() still counts the same summary it always did (one pass, same numbers)', () => {
    const bridge = new Bridge({
        tree: new Tree({
            id: 'root',
            role: ROLES.REGION,
            children: [
                { id: 'ui:a', role: ROLES.BUTTON, name: 'A' },
                { id: 'ui:b', role: ROLES.BUTTON, name: 'B', disabled: true },
                { id: 'ui:c', role: ROLES.TEXT, name: 'C', actions: [] },
                { id: 'ui:d', role: ROLES.STATUS, name: 'D' },
                { id: 'ui:e', role: ROLES.ALERT, name: 'E' },
            ],
        }),
    });
    const summary = bridge.observe().summary;
    assert.deepEqual(summary, { nodes: 6, actionable: 1, live: 2, focus: 'root' });
});

// ---- the ring is bounded by size AND by count ----------------------------

test('N37: the ring bounds a detail by SIZE, not by key count', () => {
    const ring = new EventRing(8);
    const wide = {};
    for (let i = 0; i < 4000; i += 1) wide['k' + i] = 'v';
    const entry = ring.push('change', wide);
    const size = JSON.stringify(entry.detail).length;
    assert.equal(entry.detail._truncated, true);
    assert.ok(entry.detail._dropped > 0, 'the keys that did not fit are counted, not silently kept');
    assert.ok(size <= RING_DETAIL_MAX + 128, 'a wide detail stays inside the ceiling (' + size + ' chars)');
});

test('N37: a `__proto__` key in a wire payload is data, not a prototype', () => {
    const ring = new EventRing(4);
    const detail = JSON.parse('{"__proto__":{"polluted":true},"ok":1}');
    const entry = ring.push('change', detail);
    assert.equal(Object.getPrototypeOf(entry.detail), Object.prototype);
    assert.equal({}.polluted, undefined, 'no global pollution');
    assert.deepEqual(entry.detail.__proto__, { polluted: true }, 'the key survives as an own, enumerable field');
    assert.equal(entry.detail.ok, 1);
});

// ---- the shapes that used to be quadratic --------------------------------

test('a child-before-parent node list builds in ONE pass (no quadratic scan)', () => {
    const n = 20000;
    const nodes = [];
    for (let i = n; i > 1; i -= 1) nodes.push({ id: 'n' + i, role: ROLES.GROUP, parent: 'n' + (i - 1) });
    nodes.push({ id: 'n1', role: ROLES.GROUP });

    const started = Date.now();
    const tree = treeFromNodes(nodes);
    const elapsed = Date.now() - started;

    assert.equal(tree.size(), n, 'no node is lost');
    assert.equal(tree.get('n' + n).parent, 'n' + (n - 1), 'the chain nests in the order it was served');
    assert.equal(tree.root, 'n1', 'the first parentless node IS the root');
    assert.ok(elapsed < 5000, 'a reverse chain must not take quadratic time (' + elapsed + ' ms)');
});

test('the a11y dump carries depth through the walk (no quadratic re-walk)', () => {
    const depth = 3000;
    const spec = { id: 'n0', role: ROLES.GROUP, name: 'root' };
    let cur = spec;
    for (let i = 1; i <= depth; i += 1) {
        const child = { id: 'n' + i, role: ROLES.GROUP };
        cur.children = [child];
        cur = child;
    }
    const bridge = new Bridge({ tree: new Tree(spec) });

    const started = Date.now();
    const dump = a11yDump(bridge);
    const elapsed = Date.now() - started;

    const lines = dump.split('\n');
    assert.equal(lines.length, depth + 1);
    assert.equal(lines[depth], '[ ] ' + '  '.repeat(depth) + 'group', 'indentation still follows the depth');
    assert.ok(elapsed < 3000, 'the dump must not be quadratic (' + elapsed + ' ms)');
});

// ---- the two unbounded buffers -------------------------------------------

test('N38: an oversized stdio line is refused by name and the session survives (N33 keeps the stream alive)', async () => {
    const bridge = new Bridge({ tree: new Tree({ id: 'root', role: ROLES.REGION }) });
    const client = new DoorClient({ bridge });
    const written = [];
    const output = new Writable({
        write(chunk, enc, cb) { written.push(String(chunk)); cb(); },
    });
    const input = Readable.from([
        '{"jsonrpc":"2.0","id":1,"method":"ping"}\n',
        'x'.repeat(MAX_LINE + 1024) + '\n',
        '{"jsonrpc":"2.0","id":2,"method":"ping"}\n',
    ]);

    const code = await runStdio({ client, input, output });
    assert.equal(code, 0);
    const answers = written.join('').trim().split('\n').map((l) => JSON.parse(l));
    assert.equal(answers[0].id, 1);
    assert.ok(answers.some((a) => a.error && /exceeds/.test(a.error.message)), 'the bad line is refused by name');
    assert.equal(answers[answers.length - 1].id, 2, 'the stream keeps working after the bad line');
});

test('N38: the client refuses a response bigger than its budget instead of buffering it', async () => {
    const big = new TextEncoder().encode('x'.repeat(MAX_RESPONSE + 16));
    const fakeFetch = async () => ({
        status: 200,
        ok: true,
        body: {
            getReader() {
                let sent = false;
                return {
                    async read() {
                        if (sent) return { done: true, value: undefined };
                        sent = true;
                        return { done: false, value: big };
                    },
                    async cancel() {},
                };
            },
        },
    });
    const client = new DoorClient({ url: 'http://door.test', fetch: fakeFetch });
    const res = await client.observe();
    assert.equal(res.ok, false);
    assert.match(res.reason, /more than/);
});

// ---- host data is never a selector and never an escape sequence -----------

function el(tagName, attributes = {}, children = [], textContent = '') {
    return {
        tagName,
        attributes,
        children,
        textContent,
        getAttribute(n) { return this.attributes[n] != null ? this.attributes[n] : null; },
    };
}

test('dom: an aria-labelledby id is data, never selector text', () => {
    const selectors = [];
    const root = el('form', { id: 'f' }, [
        el('label', { id: 'lbl' }, [], 'Email address'),
        el('input', { id: 'email', type: 'email', 'aria-labelledby': 'a, body' }),
        el('input', { id: 'email2', type: 'email', 'aria-labelledby': 'lbl' }),
    ]);
    // A browser-shaped fixture: querySelector sees exactly what the adapter built.
    root.querySelector = (sel) => {
        selectors.push(sel);
        return sel === '#lbl' ? root.children[0] : null;
    };
    const previous = globalThis.CSS;
    const escape = (s) => String(s).replace(/[^A-Za-z0-9_-]/g, (c) => '\\' + c);
    globalThis.CSS = { escape };
    try {
        const bridge = fromElement(root);
        // aria-labelledby is an ID LIST, and each id is escaped before it
        // becomes selector text: no raw comma or space ever reaches the engine.
        assert.deepEqual(selectors, ['#' + escape('a,'), '#' + escape('body'), '#lbl']);
        assert.equal(bridge.tree.get('dom:email2').name, 'Email address');
        assert.equal(bridge.tree.get('dom:email').name, '', 'a comma id cannot select another element');
    } finally {
        if (previous === undefined) delete globalThis.CSS;
        else globalThis.CSS = previous;
    }
});

test('tui: a control character in a name never reaches the terminal frame', () => {
    const bridge = new Bridge({
        name: 'demo\u001b[2J',
        tree: new Tree({
            id: 'root',
            role: ROLES.REGION,
            children: [{ id: 'ui:chat', role: ROLES.BUTTON, name: 'say \u001b[31mred\u001b[0m' }],
        }),
    });
    const control = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/;
    const frame = tui.render(bridge);
    assert.equal(control.test(frame), false, 'no control characters survive (the frame newline is the only one)');
    assert.ok(frame.includes('say'), 'the readable part of the name is kept');
    assert.equal(control.test(tui.hint(bridge)), false);
});

test('the capture tool is never steered by an option VALUE shaped like a flag', async () => {
    // A `see` call can come from an agent. The url and the session were already
    // validated as argv values; the flags were not, so `viewport:
    // "--output=/etc/x"` reached `eyestruct spot` as its own option.
    const spot = eyestructSpot({ bin: 'definitely-not-on-path-xyz' });
    const refused = await spot({ url: 'http://127.0.0.1:1/x', viewport: '--output=/etc/x' });
    assert.equal(refused.ok, false);
    assert.match(refused.reason, /must not be an argv flag/);
    // A lawful value falls through to the (missing) binary refusal, proving the
    // guard ran first and did not block the call.
    const passed = await spot({ url: 'http://127.0.0.1:1/x', viewport: '1280x800' });
    assert.match(passed.reason, /is not on PATH/);
});

test('N21: a form whose option slugs collide builds instead of throwing', () => {
    // "Yes" and "yes" slug alike; a duplicate field id repeats a handle. Both
    // used to throw a duplicate-handle error out of buildBridge.
    const bridge = buildBridge({ fields: [{ id: 'pick', type: 'radio', label: 'Pick', options: ['Yes', 'yes'] }] });
    assert.equal(bridge.tree.has('form:field:pick:yes'), true);
    assert.equal(bridge.tree.has('form:field:pick:yes-2'), true);
    const dup = buildBridge({ fields: [{ id: 'a', label: 'A' }, { id: 'a', label: 'Duplicate' }] });
    assert.equal(dup.tree.get('form:field:a').name, 'A', 'the first field wins, the repeat is skipped');
});

test('N8: the reference world audits clean (a read-only party row is not a dead control)', () => {
    // The audit used to flag every `listitem` that declares `actions: []`, so
    // the live Synmergia party list produced two failures on a correct world.
    const bridge = buildSynmergia({
        ok: true, frame: 7, scene: 'World', in_world: true,
        player: { id: 'p1', name: 'Aria', health: 80, max_health: 100, level: 7 },
        party: { party_id: 'g', leader_id: 'p1', members: [{ id: 'p1', name: 'Aria' }, { id: 'p2', name: 'Bo' }] },
        actions: [{ id: 'ui:HUD/Attack', kind: 'Button', action: 'Attack' }],
        events: [{ event: 'hit', data: { dmg: 5 } }],
    });
    assert.deepEqual(humanAudit(bridge), { ok: true, problems: [] });
    // The control half of the law still bites: a button with no verbs is dead.
    const dead = new Bridge({ name: 'dead' });
    dead.tree.add(null, { id: 'ui:dead', role: ROLES.BUTTON, name: 'Dead', actions: [] });
    assert.equal(humanAudit(dead).ok, false);
});

test('N39: a headless surface answers a labeled perception tree, never a fake image', async () => {
    const structure = {
        ok: true, mode: 'structure', render: 'none', reason: 'no renderer on this surface',
        world: [{ id: 'world:e9', action: 'Wolf' }], ui: [{ id: 'ui:attack', action: 'Attack' }],
        world_total: 1, ui_total: 1,
    };
    const headless = new Bridge({ name: 'headless', see: async () => structure });
    const shot = await headless.see({ label: 'probe' });
    assert.equal(shot.ok, true);
    assert.equal(shot.mode, 'structure');
    assert.equal(shot.mime, undefined, 'a structure answer is not stamped as an image');
    // The ring carries the summary, never the entries (N24/N37).
    const event = headless.events(-1).events[0];
    assert.deepEqual(event.detail, { id: 'surface:eyes', field: 'see', mode: 'structure', label: 'probe', world: 1, ui: 1 });
    // A labeled tree with no entries names nothing: still an honest failure.
    const empty = new Bridge({ name: 'empty', see: async () => ({ ok: true, mode: 'structure' }) });
    assert.match((await empty.see()).reason, /must carry the handles/);
    // And an unlabeled answer with no path/url keeps the old refusal.
    const blind = new Bridge({ name: 'blind', see: async () => ({ ok: true, nodes: [] }) });
    assert.match((await blind.see()).reason, /named no image/);
});
