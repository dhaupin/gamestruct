/**
 * gamestruct — the bridgeworks test suite.
 *
 * Covers the tree/roles vocabulary, both lanes, all three bindings (HTTP, MCP,
 * embedded), and the reference adapters. Run: `npm test`.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { Bridge, ROLES, ACTIONS, Tree, mintHandle, EventRing } from '../lib/index.mjs';
import { human, agent, bindings } from '../lib/index.mjs';
import { buildBridge as buildSynmergia, pushLog, doorNodes } from '../lib/adapters/synmergia.mjs';
import { DoorClient, pursueOne } from '../lib/adapters/vant.mjs';
import { buildBridge as buildForm, readValues as readFormValues, validate as validateForm } from '../lib/adapters/webform.mjs';
import { fromElement, roleFor, nameFor } from '../lib/adapters/dom.mjs';
import * as tui from '../lib/hosts/tui.mjs';

// A duck-typed DOM element (no jsdom; the adapter reads a tiny interface).
function el(tagName, attributes = {}, children = [], textContent = '') {
    return {
        tagName,
        attributes,
        children,
        textContent,
        getAttribute(n) { return this.attributes[n] != null ? this.attributes[n] : null; },
    };
}

function demo() {
    const b = new Bridge({ name: 'demo' });
    b.tree.add(null, { id: 'ui:start', role: ROLES.BUTTON, name: 'Start game' });
    b.tree.add(null, { id: 'ui:volume', role: ROLES.SLIDER, name: 'Volume', value: 50, min: 0, max: 100 });
    b.tree.add(null, { id: 'ui:mute', role: ROLES.CHECKBOX, name: 'Mute', checked: false });
    b.tree.add(null, { id: 'ui:status', role: ROLES.STATUS, name: 'Ready' });
    b.on('ui:start', { activate: () => 'starting' });
    b.on('ui:volume', { set_value: (v) => v });
    b.on('ui:mute', { activate: () => true });
    return b;
}

test('mintHandle requires a stable local part', () => {
    assert.equal(mintHandle('ui', 'start'), 'ui:start');
    assert.throws(() => mintHandle('ui', ''));
});

test('tree rejects duplicate handles (N19)', () => {
    const b = demo();
    assert.throws(() => b.tree.add(null, { id: 'ui:start', role: ROLES.BUTTON, name: 'dup' }));
});

test('tree.add with a null parent attaches to the root', () => {
    const b = demo();
    assert.equal(b.tree.get('root').children.length, 4);
    assert.equal(b.tree.size(), 5);
});

test('human lane: focus order is the linear traversal (N10)', () => {
    const b = demo();
    const r = human.render(b);
    assert.deepEqual(r.focusOrder, ['ui:start', 'ui:volume', 'ui:mute']);
    assert.equal(r.nodes.find((n) => n.id === 'ui:volume').value, 50);
});

test('human lane: a11y dump marks the focus (N11)', () => {
    const b = demo();
    b.focus('ui:mute');
    const dump = human.a11yDump(b);
    assert.match(dump, /\[\*\]\s+checkbox "Mute"/);
});

test('human lane: audit flags an unlabeled button (N6/N12)', () => {
    const b = new Bridge({ name: 'bad' });
    b.tree.add(null, { id: 'ui:oops', role: ROLES.BUTTON, name: '' });
    const res = human.audit(b);
    assert.equal(res.ok, false);
    assert.equal(res.problems[0].id, 'ui:oops');
});

test('human lane: audit flags a glyph, a placeholder and a duplicate pair (N30)', () => {
    const b = new Bridge({ name: 'hud' });
    b.tree.add(null, { id: 'ui:glyph', role: ROLES.BUTTON, name: 'P' });
    b.tree.add(null, { id: 'ui:symbols', role: ROLES.BUTTON, name: '**' });
    b.tree.add(null, { id: 'ui:engine', role: ROLES.BUTTON, name: '@Button@463/464' });
    b.tree.add(null, { id: 'ui:engine2', role: ROLES.BUTTON, name: 'Label5' });
    b.tree.add(null, { id: 'ui:say_a', role: ROLES.BUTTON, name: 'Say' });
    b.tree.add(null, { id: 'ui:say_b', role: ROLES.BUTTON, name: 'Say' });
    const res = human.audit(b);
    assert.equal(res.ok, false);
    assert.ok(res.problems.some((p) => p.id === 'ui:glyph' && /glyph/.test(p.problem)));
    assert.ok(res.problems.some((p) => p.id === 'ui:symbols' && /glyph/.test(p.problem)));
    assert.ok(res.problems.some((p) => p.id === 'ui:engine' && /engine-generated/.test(p.problem)));
    assert.ok(res.problems.some((p) => p.id === 'ui:engine2' && /engine-generated/.test(p.problem)));
    const dupA = res.problems.find((p) => p.id === 'ui:say_a' && /duplicate/.test(p.problem));
    assert.match(dupA.problem, /ui:say_b/, 'a duplicate names its partner');
    const dupB = res.problems.find((p) => p.id === 'ui:say_b' && /duplicate/.test(p.problem));
    assert.match(dupB.problem, /ui:say_a/);
});

test('human lane: a two-letter word is speech, not a glyph (N30)', () => {
    const b = new Bridge({ name: 'ok' });
    b.tree.add(null, { id: 'ui:ok', role: ROLES.BUTTON, name: 'OK' });
    b.tree.add(null, { id: 'ui:no', role: ROLES.BUTTON, name: 'No' });
    assert.equal(human.audit(b).ok, true);
});

test('human lane: a declared duplicate pair is allowed, a third twin is not (N30)', () => {
    const b = new Bridge({ name: 'dup' });
    b.tree.add(null, { id: 'ui:a', role: ROLES.BUTTON, name: 'Say' });
    b.tree.add(null, { id: 'ui:b', role: ROLES.BUTTON, name: 'Say' });
    assert.equal(human.audit(b, { allowDuplicates: [['ui:a', 'ui:b']] }).ok, true);
    assert.equal(human.audit(b, { allowDuplicates: [['ui:b', 'ui:a']] }).ok, true, 'the pair is unordered');
    b.tree.add(null, { id: 'ui:c', role: ROLES.BUTTON, name: 'Say' });
    const res = human.audit(b, { allowDuplicates: [['ui:a', 'ui:b']] });
    assert.equal(res.ok, false, 'a third twin cannot hide behind the pair');
    assert.equal(res.problems.filter((p) => /duplicate/.test(p.problem)).length, 3);
});

test('human lane: a repeated name on non-interactive nodes is not a control conflict (N30)', () => {
    const b = new Bridge({ name: 'quiet' });
    b.tree.add(null, { id: 'ui:s1', role: ROLES.STATUS, name: 'Ready' });
    b.tree.add(null, { id: 'ui:s2', role: ROLES.STATUS, name: 'Ready' });
    assert.equal(human.audit(b).ok, true);
});

test('human lane: auditNodes grades a plain remote snapshot with the same law (N30)', () => {
    const nodes = [
        { id: 'ui:a', role: ROLES.BUTTON, name: 'Say', actions: [ACTIONS.ACTIVATE], disabled: false },
        { id: 'ui:b', role: ROLES.BUTTON, name: 'Say', actions: [ACTIONS.ACTIVATE], disabled: false },
        { id: 'ui:c', role: ROLES.BUTTON, name: 'P', actions: [ACTIONS.ACTIVATE], disabled: false },
    ];
    const res = human.auditNodes(nodes);
    assert.equal(res.ok, false);
    assert.ok(res.problems.some((p) => p.id === 'ui:c' && /glyph/.test(p.problem)));
    assert.ok(res.problems.some((p) => p.id === 'ui:a' && /duplicate/.test(p.problem)));
});

test('human lane: live roles carry politeness (N7)', () => {
    const b = demo();
    const status = human.render(b).nodes.find((n) => n.id === 'ui:status');
    assert.equal(status.live, true);
    assert.equal(status.politeness, 'polite');
});

test('agent lane: one tool per actionable node with an inputSchema (N13)', () => {
    const tools = agent.toolCatalog(demo());
    assert.equal(tools.length, 3);
    const vol = tools.find((t) => t._handle === 'ui:volume');
    assert.deepEqual(vol.inputSchema.properties.verb.enum, [ACTIONS.SET_VALUE]);
    assert.equal(vol.inputSchema.properties.value.type, 'number');
});

test('agent lane: tool name slugs a handle (N13/N15)', () => {
    assert.equal(agent.toolName('ui:start'), 'act__ui_3a_start');
});

test('agent lane: toolCall routes back to act() (N14)', async () => {
    const b = demo();
    const res = await agent.toolCall(b, 'act__ui_3a_mute', {});
    assert.equal(res.ok, true);
    assert.equal(res.id, 'ui:mute');
});

test('agent lane: affordances list the operable handles (N14)', () => {
    const aff = agent.affordances(demo());
    assert.deepEqual(aff.map((a) => a.handle), ['ui:start', 'ui:volume', 'ui:mute']);
});

test('bridge: act refuses an unknown handle (N1/N2)', () => {
    assert.equal(demo().act('ui:nope').ok, false);
});

test('bridge: act refuses a verb the node does not declare (N2/N9)', () => {
    assert.equal(demo().act('ui:start', ACTIONS.SET_VALUE, 1).ok, false);
});

test('bridge: act refuses a disabled node (N2)', () => {
    const b = demo();
    b.tree.get('ui:start').disabled = true;
    assert.equal(b.act('ui:start').ok, false);
});

test('bridge: act records a change event (N4)', () => {
    const b = demo();
    b.act('ui:volume', ACTIONS.SET_VALUE, 75);
    const ev = b.events(-1).events;
    assert.ok(ev.some((e) => e.kind === 'change' && e.detail.id === 'ui:volume'));
});

test('bridge: events(since) is an honest cursor (N4)', () => {
    const b = demo();
    b.act('ui:start');
    const cursor = b.ring.frame;
    b.act('ui:mute');
    assert.equal(b.events(cursor).events.length, 1);
});

test('bridge: waitFor resolves on a predicate (N3)', async () => {
    const b = demo();
    const p = b.waitFor((s) => s.summary.actionable >= 3, 200);
    b.act('ui:start');
    assert.equal((await p).ok, true);
});

test('bridge: waitFor times out honestly (N3)', async () => {
    const b = demo();
    const res = await b.waitFor((s) => s.summary.nodes > 9999, 60);
    assert.equal(res.ok, false);
    assert.equal(res.reason, 'timeout');
});

test('ring: capacity drops the oldest entries', () => {
    const ring = new EventRing(3);
    for (let i = 0; i < 5; i++) ring.push('change', { id: 'n' + i });
    assert.equal(ring.all().length, 3);
    assert.equal(ring.all()[0].detail.id, 'n2');
});

test('http binding: serves observe/act/events (N16)', async () => {
    const handle = bindings.http.createHandler(demo());
    const obs = await handle({ method: 'GET', url: '/observe' });
    assert.equal(obs.status, 200);
    assert.ok(obs.body.nodes.length);
    const act = await handle({ method: 'POST', url: '/act', body: { id: 'ui:start' } });
    assert.equal(act.body.ok, true);
    const ev = await handle({ method: 'GET', url: '/events?since=-1' });
    assert.ok(ev.body.events.length);
});

test('http binding: fail-closed on a bad token (N20)', async () => {
    const handle = bindings.http.createHandler(demo(), { token: 't0k' });
    assert.equal((await handle({ method: 'GET', url: '/observe', headers: {} })).status, 401);
    const ok = await handle({ method: 'GET', url: '/observe', headers: { authorization: 'Bearer t0k' } });
    assert.equal(ok.status, 200);
});

test('http binding: 404 on an unknown route', async () => {
    const handle = bindings.http.createHandler(demo());
    assert.equal((await handle({ method: 'GET', url: '/nope' })).status, 404);
});

test('mcp binding: initialize/tools-list/tools-call (N17)', async () => {
    const handle = bindings.mcp.createHandler(demo());
    const init = await handle({ id: 1, method: 'initialize' });
    assert.ok(init.result.serverInfo.name.includes('demo'));
    const list = await handle({ id: 2, method: 'tools/list' });
    const start = list.result.tools.find((t) => t._handle === 'ui:start');
    const call = await handle({ id: 3, method: 'tools/call', params: { name: start.name, arguments: { verb: 'activate' } } });
    assert.equal(call.result.isError, false);
});

test('mcp binding: an unknown method is a JSON-RPC error', async () => {
    const handle = bindings.mcp.createHandler(demo());
    const res = await handle({ id: 9, method: 'nope' });
    assert.equal(res.error.code, -32601);
});

// --- the eyes: the optional fifth primitive ------------------------------

test('eyes: a blind surface refuses see() honestly, and advertises no see tool', async () => {
    const b = demo();
    assert.equal(b.canSee, false);
    const res = await b.see();
    assert.equal(res.ok, false);
    assert.match(res.reason, /no eyes/);
    assert.ok(!agent.toolCatalog(b).some((t) => t.name === 'see'));
});

test('eyes: a sighted surface answers see() and advertises the see tool', async () => {
    const b = demo();
    b.onSee((opts) => ({ path: '/tmp/eyes-' + (opts.label || 'x') + '.png', bytes: 4096, width: 640, height: 360 }));
    assert.equal(b.canSee, true);
    const tool = agent.toolCatalog(b).find((t) => t.name === 'see');
    assert.ok(tool, 'the see tool is advertised once a capture fn is registered');
    assert.equal(tool._handle, 'surface:eyes');
    const res = await b.see({ label: 'boot' });
    assert.equal(res.ok, true);
    assert.equal(res.path, '/tmp/eyes-boot.png');
    assert.equal(res.mime, 'image/png');
    // Seeing lands on the ring, so both lanes read it (not a silent side effect).
    assert.ok(b.events(-1).events.some((e) => e.detail && e.detail.field === 'see'));
});

test('eyes: a capture that names no image is an honest failure', async () => {
    const b = demo();
    b.onSee(() => ({ bytes: 4096 }));   // no path, no url
    const res = await b.see();
    assert.equal(res.ok, false);
    assert.match(res.reason, /no image/);
});

test('eyes: a capture that throws is an honest failure, never a crash', async () => {
    const b = demo();
    b.onSee(() => { throw new Error('no framebuffer'); });
    const res = await b.see();
    assert.equal(res.ok, false);
    assert.match(res.reason, /no framebuffer/);
});

test('eyes: an explicitly-refused capture passes through untouched', async () => {
    const b = demo();
    b.onSee(() => ({ ok: false, reason: 'blank frame' }));
    const res = await b.see();
    assert.equal(res.ok, false);
    assert.equal(res.reason, 'blank frame');
});

test('eyes: HTTP /see serves a capture, 404s a blind surface', async () => {
    const blind = bindings.http.createHandler(demo());
    assert.equal((await blind({ method: 'GET', url: '/see' })).status, 404);
    const sighted = demo();
    sighted.onSee(() => ({ path: '/tmp/wire.png', bytes: 2048 }));
    const handle = bindings.http.createHandler(sighted);
    const res = await handle({ method: 'POST', url: '/see', body: { label: 'wire' } });
    assert.equal(res.status, 200);
    assert.equal(res.body.path, '/tmp/wire.png');
});

test('eyes: MCP tools/call "see" and the direct "see" method both capture', async () => {
    const b = demo();
    b.onSee((opts) => ({ path: '/tmp/mcp-' + (opts.label || 'x') + '.png', bytes: 2048 }));
    const handle = bindings.mcp.createHandler(b);
    const viaTool = await handle({ id: 1, method: 'tools/call', params: { name: 'see', arguments: { label: 'a' } } });
    assert.equal(viaTool.result.isError, false);
    assert.equal(JSON.parse(viaTool.result.content[0].text).path, '/tmp/mcp-a.png');
    const direct = await handle({ id: 2, method: 'see', params: { label: 'b' } });
    assert.equal(direct.result.path, '/tmp/mcp-b.png');
});

test('eyes: MCP "see" on a blind surface is a JSON-RPC error, not a fake image', async () => {
    const handle = bindings.mcp.createHandler(demo());
    const res = await handle({ id: 1, method: 'see' });
    assert.ok(res.error, 'a blind surface returned an error');
    assert.match(res.error.message, /no eyes/);
});

// A real Synmergia door `observe()` snapshot (the exact shape
// agent_driver.observe() emits). Used verbatim so the adapter is pinned to
// the door, not to an invented shape.
function doorSnapshot() {
    return {
        ok: true,
        frame: 42,
        enabled: true,
        scene: 'GlobeWorld',
        in_world: true,
        player: {
            id: 'p1', name: 'Kestrel',
            position: { x: 1, y: 2, z: 3 },
            health: 80, max_health: 100, is_dead: false,
            level: 7, mana: 40, stamina: 55, char_class: 'cleric', species: 'human',
        },
        target: { id: 'wolf_1', name: 'Wolf' },
        party: { party_id: 'pt1', leader_id: 'p1', members: [{ id: 'p2', name: 'Aria' }] },
        actions: [
            { id: 'world:wolf_1', kind: 'entity', action: 'Attack Wolf', detail: '3m away, level 4', disabled: false },
            { id: 'ui:MainMenu/MenuButtons/StartButton', kind: 'button', action: 'Start game', detail: '', disabled: false },
            { id: 'ui:Login/Center/Panel/Form/UsernameField', kind: 'lineedit', action: 'Username input field', detail: '', disabled: false, value: '' },
        ],
        events: [{ t: 100, frame: 42, event: 'damage_dealt', data: { a: 'wolf_1', c: 12 } }],
    };
}

test('synmergia adapter: maps the REAL door snapshot (not an invented one)', () => {
    const b = buildSynmergia(doorSnapshot());
    assert.ok(b.tree.has('world:player:hp'));
    assert.equal(b.tree.get('world:player:hp').value, 80);
    assert.equal(b.tree.get('world:player:hp').max, 100);
    assert.equal(b.tree.get('world:target').value, 'Wolf');
    // THE HANDLE LAW: the door's own handles survive as node ids, unchanged
    assert.ok(b.tree.has('world:wolf_1'));
    assert.ok(b.tree.has('ui:MainMenu/MenuButtons/StartButton'));
    assert.equal(b.tree.get('world:wolf_1').role, ROLES.LISTITEM);
    assert.equal(b.tree.get('ui:MainMenu/MenuButtons/StartButton').role, ROLES.BUTTON);
    // both lanes read the same nodes
    assert.ok(human.render(b).focusOrder.includes('world:wolf_1'));
    assert.ok(agent.toolCatalog(b).some((t) => t._handle === 'ui:MainMenu/MenuButtons/StartButton'));
});

test('synmergia adapter: act() forwards the door handle VERBATIM', async () => {
    const sent = [];
    const b = buildSynmergia(doorSnapshot(), {
        send: async (verb, args) => { sent.push([verb, args]); return { ok: true }; },
    });
    await b.act('ui:MainMenu/MenuButtons/StartButton', ACTIONS.ACTIVATE);
    await b.act('world:wolf_1', ACTIONS.ACTIVATE);
    assert.equal(sent.length, 2);
    assert.deepEqual(sent[0], ['act', { id: 'ui:MainMenu/MenuButtons/StartButton' }]);
    assert.deepEqual(sent[1], ['act', { id: 'world:wolf_1' }]);
});

test('synmergia adapter: a settable control advertises set_value and forwards it', async () => {
    const sent = [];
    const b = buildSynmergia(doorSnapshot(), {
        send: async (verb, args) => { sent.push([verb, args]); return { ok: true }; },
    });
    const field = b.tree.get('ui:Login/Center/Panel/Form/UsernameField');
    // The affordance mirrors the role: a textbox offers set_value, a button does not.
    assert.deepEqual(field.actions, [ACTIONS.SET_VALUE]);
    assert.deepEqual(b.tree.get('ui:MainMenu/MenuButtons/StartButton').actions, [ACTIONS.ACTIVATE]);
    await b.act('ui:Login/Center/Panel/Form/UsernameField', ACTIONS.SET_VALUE, 'Ada');
    assert.deepEqual(sent[0], ['act', { id: 'ui:Login/Center/Panel/Form/UsernameField', verb: 'set_value', value: 'Ada' }]);
});

test('synmergia adapter: a DECLARED verb set wins over the role guess (N9)', async () => {
    const snap = doorSnapshot();
    const row = snap.actions.find((a) => a.id === 'ui:Login/Center/Panel/Form/UsernameField');
    // A door that publishes `verbs` is believed: the class-name guess never
    // overrides a declaration, and a verb it does NOT declare is refused here,
    // before the wire -- the bridge never sends what the node does not advertise.
    row.verbs = [ACTIONS.SET_VALUE, ACTIONS.FOCUS];
    const sent = [];
    const b = buildSynmergia(snap, {
        send: async (verb, args) => { sent.push([verb, args]); return { ok: true }; },
    });
    assert.deepEqual(b.tree.get(row.id).actions, [ACTIONS.SET_VALUE, ACTIONS.FOCUS]);
    await b.act(row.id, ACTIONS.FOCUS);
    assert.deepEqual(sent[0], ['act', { id: row.id }]);
    const refused = await b.act(row.id, ACTIONS.ACTIVATE);
    assert.equal(refused.ok, false);
    assert.match(refused.reason, /does not accept/);
    assert.equal(sent.length, 1);
});

test('synmergia adapter: a door WITHOUT verbs keeps the role-derived set', () => {
    const b = buildSynmergia(doorSnapshot());
    assert.deepEqual(b.tree.get('ui:Login/Center/Panel/Form/UsernameField').actions, [ACTIONS.SET_VALUE]);
    assert.deepEqual(b.tree.get('ui:MainMenu/MenuButtons/StartButton').actions, [ACTIONS.ACTIVATE]);
});

test('synmergia adapter: a door event record becomes a readable line', () => {
    const b = buildSynmergia({ scene: 's' });
    const n = pushLog(b, [
        { t: 1, frame: 2, event: 'damage_dealt', data: { a: 'wolf_1', c: 12 } },
        'You hit the Wolf for 12.',
        { text: 'plain' },
    ]);
    assert.equal(n, 3);
    assert.equal(b.events(-1).events.length, 3);
});

test('synmergia adapter: a partial (out-of-world) snapshot still renders', () => {
    const b = buildSynmergia({ ok: true, frame: 0, in_world: false, player: null, actions: [] });
    assert.equal(b.name, 'synmergia');
    assert.ok(b.tree.has('world:log'));
});

test('synmergia adapter: without a see sender the surface is honestly blind', async () => {
    const b = buildSynmergia(doorSnapshot());
    assert.equal(b.canSee, false);
    const res = await b.see();
    assert.equal(res.ok, false);
    assert.match(res.reason, /no eyes/);
});

test('synmergia adapter: a see sender gives the bridge eyes (forwards the door verb)', async () => {
    const calls = [];
    const b = buildSynmergia(doorSnapshot(), {
        see: async (verb, args) => {
            calls.push([verb, args]);
            return { ok: true, path: '/tmp/syn-see.png', url: 'file:///tmp/syn-see.png', bytes: 352000, width: 1280, height: 720 };
        },
    });
    assert.equal(b.canSee, true);
    assert.ok(agent.toolCatalog(b).some((t) => t.name === 'see'), 'the see tool is advertised');
    const res = await b.see({ label: 'world' });
    assert.equal(res.ok, true);
    assert.equal(res.path, '/tmp/syn-see.png');
    assert.equal(res.width, 1280);
    assert.deepEqual(calls[0], ['see', { label: 'world' }]);
});

test('vant adapter: DoorClient drives an in-process bridge', async () => {
    const b = demo();
    const client = new DoorClient({ bridge: b });
    const snap = await client.observe();
    assert.ok(snap.nodes.length);
    const found = await client.find({ role: ROLES.BUTTON, name: 'start' });
    assert.equal(found.id, 'ui:start');
    const res = await client.act('ui:start');
    assert.equal(res.ok, true);
});

test('vant adapter: find() reads a REAL world door via mapNodes (not just nodes)', async () => {
    // The catalog leg was fixed to fold a world door's flat `actions[]`
    // through mapNodes; find() read `snap.nodes` directly and was blind on
    // exactly the doors that need it. The SAME normalizer must drive both.
    const http = await import('node:http');
    const server = http.createServer((req, res) => {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify(req.url.startsWith('/observe') ? doorSnapshot() : { ok: true }));
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const port = server.address().port;
    try {
        const client = new DoorClient({ url: 'http://127.0.0.1:' + port, mapNodes: doorNodes });
        const found = await client.find({ name: 'start' });
        assert.ok(found, 'find() located a handle over a world-door wire');
        assert.equal(found.id, 'ui:MainMenu/MenuButtons/StartButton');
        assert.equal(found.role, ROLES.BUTTON);
        // Role filter rides the same fold.
        const wolf = await client.find({ role: ROLES.LISTITEM });
        assert.equal(wolf.id, 'world:wolf_1');
        // No match -> null, never a throw; a blind door (no mapNodes) -> null.
        assert.equal(await client.find({ name: 'nope' }), null);
        const blind = new DoorClient({ url: 'http://127.0.0.1:' + port });
        assert.equal(await blind.find({ name: 'start' }), null);
    } finally {
        await new Promise((r) => server.close(r));
    }
});

test('vant adapter: DoorClient catalog over a bridge', async () => {
    const client = new DoorClient({ bridge: demo() });
    const cat = await client.catalog();
    assert.equal(cat.ok, true);
    assert.equal(cat.tools.length, 3);
});

test('vant adapter: DoorClient.see over an in-process bridge forwards to the door', async () => {
    const b = demo();
    b.onSee((opts) => ({ path: '/tmp/client-' + (opts.label || 'x') + '.png', bytes: 1024 }));
    const client = new DoorClient({ bridge: b });
    const res = await client.see({ label: 'look' });
    assert.equal(res.ok, true);
    assert.equal(res.path, '/tmp/client-look.png');
});

test('vant adapter: DoorClient.see on a blind bridge refuses honestly', async () => {
    const client = new DoorClient({ bridge: demo() });
    const res = await client.see();
    assert.equal(res.ok, false);
    assert.match(res.reason, /no eyes/);
});

test('vant adapter: DoorClient carries a principal on the remote wire (multi-agent door)', async () => {
    const calls = [];
    const fakeFetch = async (url, options = {}) => {
        calls.push({ url, method: options.method, body: options.body ? JSON.parse(options.body) : null });
        return { ok: true, status: 200, json: async () => ({ ok: true, nodes: [] }) };
    };
    const client = new DoorClient({ url: 'http://127.0.0.1:3789', fetch: fakeFetch });
    // observe: a principal rides the door's own ?principal= query.
    await client.observe({ principal: 'rook' });
    assert.equal(calls[0].url, 'http://127.0.0.1:3789/observe?principal=rook');
    // act: the principal rides TOP-LEVEL, so a scalar value never swallows it.
    await client.act('world:wolf_7', 'activate', 'x', { principal: 'rook' });
    assert.deepEqual(calls[1].body, { id: 'world:wolf_7', verb: 'activate', value: 'x', principal: 'rook' });
    // No principal: the reference shapes are byte-identical.
    await client.observe();
    assert.equal(calls[2].url, 'http://127.0.0.1:3789/observe');
    await client.act('ui:start');
    assert.deepEqual(calls[3].body, { id: 'ui:start' });
});

test('vant adapter: pursueOne folds a world door through mapNodes (not just snap.nodes)', async () => {
    const sent = [];
    const client = new DoorClient({
        url: 'http://door.example',
        mapNodes: doorNodes,
        fetch: async (_url, init) => {
            const body = init && init.body ? JSON.parse(init.body) : null;
            if (body && body.id) sent.push(body);
            return { ok: true, json: async () => (body && body.id ? { ok: true, id: body.id } : doorSnapshot()) };
        },
    });
    const res = await pursueOne(client);
    assert.equal(res.ok, true);
    assert.equal(res.handle, 'world:wolf_1', 'the first actionable node on the world wire');
    assert.deepEqual(sent[0], { id: 'world:wolf_1', verb: 'activate' });
});

test('vant adapter: pursueOne, find and catalog all see a rows door', async () => {
    // A v1.5 door serves flat rows and nothing else. Every consumer of the
    // snapshot used to answer that with "no nodes", so the agent lane was
    // blind to exactly the door that describes the most surface.
    const sent = [];
    const rows = [
        { id: 'ui:HUD/Start', kind: 'button', role: 'button', name: 'Start game', actions: ['activate'] },
        { id: 'ui:HUD/Status', kind: 'label', role: 'status', name: 'You are dead', live: true },
    ];
    const client = new DoorClient({
        url: 'http://door.example',
        fetch: async (_url, init) => {
            const body = init && init.body ? JSON.parse(init.body) : null;
            if (body && body.id) { sent.push(body); return { ok: true, json: async () => ({ ok: true, id: body.id }) }; }
            return { ok: true, json: async () => ({ ok: true, surface: 'hud', canSee: false, rows }) };
        },
    });
    const found = await client.find({ role: 'button' });
    assert.equal(found && found.id, 'ui:HUD/Start');
    const cat = await client.catalog();
    assert.equal(cat.ok, true);
    assert.ok(cat.tools.some((t) => t._handle === 'ui:HUD/Start'), JSON.stringify(cat.tools));
    const res = await pursueOne(client);
    assert.equal(res.ok, true);
    assert.equal(res.handle, 'ui:HUD/Start');
    assert.deepEqual(sent[0], { id: 'ui:HUD/Start', verb: 'activate' });
});

test('vant adapter: pursueOne does exactly one act', async () => {
    const b = demo();
    let acts = 0;
    const client = new DoorClient({ bridge: b });
    const orig = client.act.bind(client);
    client.act = async (...a) => { acts += 1; return orig(...a); };
    const res = await pursueOne(client);
    assert.equal(res.ok, true);
    assert.equal(acts, 1);
});

test('vant adapter: an unreachable door is reported, never thrown', async () => {
    const client = new DoorClient({ url: 'http://127.0.0.1:9', token: 'x' });
    const res = await client.observe();
    assert.equal(res.ok, false);
    assert.match(res.reason, /unreachable/);
});

test('vant adapter: DoorClient injects the fetch (the transport wall, N25)', async () => {
    // A door URL is an operator-supplied address; a brain must be able to
    // route every call through its OWN walled fetch. Inject one and prove it
    // is the one called -- global fetch is never touched.
    const calls = [];
    const wall = async (url, opts) => {
        calls.push({ url, method: opts.method });
        return { ok: true, status: 200, json: async () => ({ ok: true, nodes: [], frame: 0 }) };
    };
    const client = new DoorClient({ url: 'http://door.example', token: 't', fetch: wall });
    const res = await client.observe();
    assert.equal(res.ok, true);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'http://door.example/observe');
    assert.equal(calls[0].method, 'GET');
});

test('vant adapter: a 409 refusal body is returned verbatim (the door reason, not "http 409", N26)', async () => {
    // N2/N21: the binding carries a refusal as HTTP 409 with a { ok:false,
    // reason } body. The client must read that body as DATA, never collapse it
    // to a generic http status -- the door's own reason is the value.
    const wall = async () => ({ ok: false, status: 409, json: async () => ({ ok: false, reason: 'no such handle: ui:nope' }) });
    const client = new DoorClient({ url: 'http://door.example', fetch: wall });
    const res = await client.act('ui:nope', 'activate');
    assert.equal(res.ok, false);
    assert.equal(res.reason, 'no such handle: ui:nope');
});

test('vant adapter: a 408 honest timeout body is returned verbatim', async () => {
    // N3: a wait_for that times out is HTTP 408 with { ok:false, reason:'timeout' }.
    const wall = async () => ({ ok: false, status: 408, json: async () => ({ ok: false, reason: 'timeout' }) });
    const client = new DoorClient({ url: 'http://door.example', fetch: wall });
    const res = await client.waitFor({ any: true }, 10);
    assert.equal(res.ok, false);
    assert.equal(res.reason, 'timeout');
});

test('bridge: observe advertises whether the surface has eyes (N5/N29)', () => {
    const b = demo();
    assert.equal(b.observe().canSee, false);
    b.onSee(() => ({ path: '/tmp/frame.png' }));
    assert.equal(b.observe().canSee, true);
});

test('http binding: /health reports canSee and /wait_for refuses a missing predicate (N28/N29)', async () => {
    const b = demo();
    const handle = bindings.http.createHandler(b);
    assert.equal((await handle({ method: 'GET', url: '/health' })).body.canSee, false);
    b.onSee(() => ({ path: '/tmp/frame.png' }));
    assert.equal((await handle({ method: 'GET', url: '/health' })).body.canSee, true);

    // A dropped function predicate must not become "match everything".
    const bad = await handle({ method: 'POST', url: '/wait_for', body: { timeoutMs: 10 } });
    assert.equal(bad.status, 400);
    assert.match(bad.body.reason, /requires a predicate/);
    const notObject = await handle({ method: 'POST', url: '/wait_for', body: { predicate: 'focus', timeoutMs: 10 } });
    assert.equal(notObject.status, 400);

    // An EMPTY predicate is still lawful: "wait until the door is alive".
    const empty = await handle({ method: 'POST', url: '/wait_for', body: { predicate: {}, timeoutMs: 10 } });
    assert.equal(empty.status, 200);
    const hit = await handle({ method: 'POST', url: '/wait_for', body: { predicate: { focus: 'root' }, timeoutMs: 10 } });
    assert.equal(hit.status, 200);
});

test('vant adapter: a remote wait_for refuses a function predicate instead of matching everything (N28)', async () => {
    let called = false;
    const client = new DoorClient({
        url: 'http://door.example',
        fetch: async () => { called = true; return { ok: true, json: async () => ({ ok: true }) }; },
    });
    const res = await client.waitFor((snap) => snap.anything === true, 10);
    assert.equal(res.ok, false);
    assert.match(res.reason, /cannot evaluate a function predicate/);
    assert.equal(called, false, 'nothing was sent to the door');
});

test('vant adapter: a remote wait_for carries an object predicate as data (N28)', async () => {
    let body = null;
    const client = new DoorClient({
        url: 'http://door.example',
        fetch: async (_url, init) => {
            body = JSON.parse(init.body);
            return { ok: true, json: async () => ({ ok: true, frame: 3 }) };
        },
    });
    const res = await client.waitFor({ focus: 'ui:start' }, 10);
    assert.equal(res.ok, true);
    assert.deepEqual(body.predicate, { focus: 'ui:start' });
});

test('vant adapter: a remote catalog reads the door\'s advertised eyes (N29)', async () => {
    const nodes = [{ id: 'ui:x', role: ROLES.BUTTON, name: 'X', actions: [ACTIONS.ACTIVATE], disabled: false }];
    const fetchFor = (canSee) => async () => ({ ok: true, json: async () => ({ ok: true, canSee, nodes }) });
    const blind = new DoorClient({ url: 'http://door.example', fetch: fetchFor(false) });
    assert.ok(!(await blind.catalog()).tools.some((t) => t.name === 'see'), 'a blind door advertises no eye');
    const sighted = new DoorClient({ url: 'http://door.example', fetch: fetchFor(true) });
    assert.ok((await sighted.catalog()).tools.some((t) => t.name === 'see'), 'a sighted door advertises its eye');
});

test('agent lane: toolCatalog builds from a bare node list (the wire shape)', () => {
    // Over the wire there is no bridge object -- only observe().nodes. The
    // catalog must build from that snapshot, and a remote door carries eyes.
    const nodes = agent.toolCatalog(demo()).map((t) => ({
        id: t._handle, role: t._role, name: t.name, actions: t._actions, disabled: false,
    })).filter((n) => !String(n.id).startsWith('surface:'));
    const tools = agent.toolCatalog(nodes, { canSee: true });
    assert.ok(tools.some((t) => t._handle === 'ui:start'));
    assert.ok(tools.some((t) => t.name === 'see'), 'the remote catalog advertises the eyes');
    assert.ok(!agent.toolCatalog(nodes).some((t) => t.name === 'see'), 'blind by default');
});

test('vant adapter: DoorClient.catalog over a remote door uses observe (not a dead route)', async () => {
    // A tiny real HTTP server that serves the four primitives the way a
    // gamestruct door does. catalog() must read observe().nodes, never POST
    // a /mcp/exec the door never had.
    const http = await import('node:http');
    const bridge = demo();
    const handle = bindings.http.createHandler(bridge);
    const server = http.createServer(async (req, res) => {
        let raw = '';
        for await (const chunk of req) raw += chunk;
        const parsed = await handle({ method: req.method, url: req.url, body: raw ? JSON.parse(raw) : undefined, headers: req.headers });
        res.writeHead(parsed.status, { 'content-type': 'application/json' });
        res.end(JSON.stringify(parsed.body));
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const port = server.address().port;
    try {
        const client = new DoorClient({ url: 'http://127.0.0.1:' + port });
        const cat = await client.catalog();
        assert.equal(cat.ok, true);
        assert.ok(cat.tools.some((t) => t._handle === 'ui:start'), 'catalog read the live tree');
        // This demo bridge never registered a capture, so observe() says
        // canSee:false and the catalog must NOT advertise an eye it lacks (N29).
        assert.ok(!cat.tools.some((t) => t.name === 'see'), 'a blind remote door advertises no see tool');
    } finally {
        await new Promise((r) => server.close(r));
    }
});

test('synmergia adapter: doorNodes folds the WHOLE world, in parity with the local build', () => {
    // The door serves its own snapshot (player / target / actions / party /
    // events), NOT a serialized tree. doorNodes is the ONE normalizer, and it
    // shares the SAME population path as buildBridge: a remote brain sees the
    // player's health and the party, not just the action bar.
    const nodes = doorNodes(doorSnapshot());
    const local = buildSynmergia(doorSnapshot()).tree.list();
    assert.deepEqual(nodes.map((n) => n.id), local.map((n) => n.id), 'remote and local describe the same tree');
    const wolf = nodes.find((n) => n.id === 'world:wolf_1');
    assert.equal(wolf.role, ROLES.LISTITEM);
    assert.deepEqual(wolf.actions, [ACTIONS.ACTIVATE]);
    assert.equal(wolf.name, 'Attack Wolf');
    const field = nodes.find((n) => n.id.endsWith('UsernameField'));
    assert.equal(field.role, ROLES.TEXTBOX);
    assert.deepEqual(field.actions, [ACTIONS.SET_VALUE]);
    // The world state a remote brain needs is present, not only the actions.
    assert.equal(nodes.find((n) => n.id === 'world:player:hp').value, 80);
    assert.equal(nodes.find((n) => n.id === 'world:target').value, 'Wolf');
    assert.ok(nodes.some((n) => n.id === 'world:party:p2'));
    // An absent snapshot is an empty list, never a throw; an empty snapshot
    // yields exactly what the local build yields (the log region).
    assert.deepEqual(doorNodes(null), []);
    assert.deepEqual(doorNodes({}).map((n) => n.id), buildSynmergia({}).tree.list().map((n) => n.id));
});

test('vant adapter: DoorClient.catalog over a REAL world door (actions wire) with mapNodes', async () => {
    // The exact drift the family carried: a world door's observe() serves its
    // own snapshot, so a remote catalog must fold it via mapNodes. Build the
    // door from the synmergia adapter (the real wire shape) and prove the
    // remote catalog reads the live handles -- the door's own, unchanged.
    const http = await import('node:http');
    // The door serves its OWN snapshot on /observe -- a flat `actions[]`, not a
    // serialized tree. This is the wire a real world door speaks.
    const server = http.createServer((req, res) => {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify(req.url.startsWith('/observe') ? doorSnapshot() : { ok: true }));
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const port = server.address().port;
    try {
        // The world door's snapshot has no capability field, so the operator
        // states its eyes explicitly (N29); the catalog then advertises `see`.
        const client = new DoorClient({ url: 'http://127.0.0.1:' + port, mapNodes: doorNodes, canSee: true });
        const cat = await client.catalog();
        assert.equal(cat.ok, true);
        assert.ok(cat.tools.some((t) => t._handle === 'ui:MainMenu/MenuButtons/StartButton'), 'catalog read the live handle');
        assert.ok(cat.tools.some((t) => t._handle === 'ui:Login/Center/Panel/Form/UsernameField' && t._actions.includes(ACTIONS.SET_VALUE)), 'a settable control survives the wire');
        assert.ok(cat.tools.some((t) => t.name === 'see'), 'a door with eyes advertises the see tool');
        // The same door, unstated: no capability field means no eye advertised.
        const unstated = new DoorClient({ url: 'http://127.0.0.1:' + port, mapNodes: doorNodes });
        assert.ok(!(await unstated.catalog()).tools.some((t) => t.name === 'see'), 'no capability, no eye');
        // Without mapNodes a bare world door honestly reports it served no nodes.
        const blind = new DoorClient({ url: 'http://127.0.0.1:' + port });
        const noMap = await blind.catalog();
        assert.equal(noMap.ok, false);
        assert.match(noMap.reason, /no nodes/);
    } finally {
        await new Promise((r) => server.close(r));
    }
});

// --- the generality receipt: a surface that is not a game ------------------

test('webform adapter: a plain form builds the SAME tree both lanes read', () => {
    const b = buildForm({
        surface: 'contact',
        fields: [
            { id: 'name', label: 'Your name', type: 'text', required: true },
            { id: 'email', label: 'Email', type: 'email', required: true },
        ],
        submit: { label: 'Send' },
    });
    // the human lane: every interactive node has an accessible name, audit clean
    assert.equal(human.audit(b).ok, true);
    assert.ok(human.render(b).focusOrder.includes('form:field:name'));
    // the agent lane: one tool per actionable node
    const tools = agent.toolCatalog(b);
    assert.ok(tools.some((t) => t._handle === 'form:field:name'));
    assert.ok(tools.some((t) => t._handle === 'form:submit'));
});

test('webform adapter: set_value fills a field, and the value is readable back', async () => {
    const b = buildForm({ fields: [{ id: 'name', label: 'Name', type: 'text' }] });
    const res = await b.act('form:field:name', 'set_value', 'Ada');
    assert.equal(res.ok, true);
    assert.equal(readFormValues(b).name, 'Ada');
    assert.equal(b.tree.get('form:field:name').value, 'Ada');
});

test('webform adapter: a radio group is a GROUP of RADIOs, one checked', async () => {
    const b = buildForm({ fields: [{ id: 'plan', label: 'Plan', type: 'radio', options: ['Free', 'Pro'] }] });
    assert.equal(b.tree.get('form:field:plan').role, ROLES.GROUP);
    await b.act('form:field:plan:pro', 'activate');
    assert.equal(b.tree.get('form:field:plan:pro').checked, true);
    assert.equal(b.tree.get('form:field:plan:free').checked, false);
    assert.equal(readFormValues(b).plan, 'Pro');
});

test('webform adapter: submit refuses an invalid form by name, never silently', async () => {
    const b = buildForm({
        fields: [{ id: 'email', label: 'Email', type: 'email', required: true }],
        submit: { label: 'Send' },
    });
    const res = await b.act('form:submit');
    assert.equal(res.ok, false);
    assert.equal(res.reason, 'invalid');
    assert.equal(res.errors[0].field, 'email');
    // the refusal is announced to the human lane (a live region), not swallowed
    const live = b.events(0).events.filter((e) => e.kind === 'announce');
    assert.ok(live.length >= 1);
});

test('webform adapter: a valid form submits once and forwards its values', async () => {
    const sent = [];
    const b = buildForm({
        fields: [{ id: 'name', label: 'Name', type: 'text', required: true }],
        submit: { label: 'Send' },
    }, { send: async (verb, args) => { sent.push([verb, args]); return { ok: true }; } });
    await b.act('form:field:name', 'set_value', 'Ada');
    const res = await b.act('form:submit');
    assert.equal(res.ok, true);
    assert.equal(sent.length, 1);
    assert.equal(sent[0][0], 'submit');
    assert.equal(sent[0][1].values.name, 'Ada');
});

test('webform adapter: validate reports required + malformed email honestly', () => {
    const spec = {
        fields: [
            { id: 'name', label: 'Name', type: 'text', required: true },
            { id: 'email', label: 'Email', type: 'email' },
        ],
    };
    assert.equal(validateForm(spec, { name: 'Ada', email: 'not-an-email' }).ok, false);
    assert.equal(validateForm(spec, { name: 'Ada', email: 'ada@example.com' }).ok, true);
    assert.equal(validateForm(spec, {}).errors.length, 1);
});

// --- the second non-game surface: a live DOM subtree -----------------------

test('dom adapter: a real element builds the SAME tree both lanes read', () => {
    const form = el('form', { id: 'login' }, [
        el('h1', {}, [], 'Sign in'),
        el('input', { id: 'user', type: 'text', 'aria-label': 'Username' }),
        el('button', { id: 'go', type: 'submit' }, [], 'Log in'),
    ]);
    const b = fromElement(form);
    assert.equal(b.tree.get('dom:user').role, ROLES.TEXTBOX);
    assert.equal(b.tree.get('dom:go').role, ROLES.BUTTON);
    assert.equal(b.tree.get('dom:user').name, 'Username');
    assert.equal(human.audit(b).ok, true);
    assert.ok(agent.toolCatalog(b).some((t) => t._handle === 'dom:user'));
});

test('dom adapter: a label[for] names its field (real a11y shape)', () => {
    const form = el('form', { id: 'f' }, [
        el('label', { for: 'email' }, [], 'Email address'),
        el('input', { id: 'email', type: 'email' }),
    ]);
    const b = fromElement(form);
    assert.equal(b.tree.get('dom:email').name, 'Email address');
    assert.equal(human.audit(b).ok, true);
});

test('dom adapter: aria-hidden subtrees are not in the tree', () => {
    const doc = el('div', { id: 'root' }, [
        el('button', { id: 'real' }, [], 'Real'),
        el('div', { id: 'ghost', 'aria-hidden': 'true' }, [el('button', { id: 'hidden' }, [], 'Nope')]),
    ]);
    const b = fromElement(doc);
    assert.ok(b.tree.get('dom:real'));
    assert.equal(b.tree.get("dom:ghost"), null);
    assert.equal(b.tree.get("dom:hidden"), null);
});

test('dom adapter: roleFor + nameFor follow ARIA order', () => {
    assert.equal(roleFor(el('input', { type: 'range' })), ROLES.SLIDER);
    assert.equal(roleFor(el('div', { role: 'switch' })), ROLES.SWITCH);
    assert.equal(roleFor(el('a', { href: '/x' })), ROLES.LINK);
    assert.equal(roleFor(el('a', {})), ROLES.TEXT);
    assert.equal(nameFor(el('img', { alt: 'Logo' })), 'Logo');
    assert.equal(nameFor(el('button', { 'aria-label': 'Close' }, [], 'x')), 'Close');
});

test('dom adapter: act() routes through the door with the node handle', async () => {
    const sent = [];
    const doc = el('form', { id: 'f' }, [el('input', { id: 'q', type: 'text', 'aria-label': 'Query' })]);
    const b = fromElement(doc, { act: (h, v, val) => { sent.push([h, v, val]); return { ok: true }; } });
    const res = await b.act('dom:q', 'set_value', 'hello');
    assert.equal(res.ok, true);
    assert.deepEqual(sent, [['dom:q', 'set_value', 'hello']]);
});

test('dom adapter: a select exposes its options as selectable nodes (a11y + agent)', async () => {
    const sent = [];
    const form = el('form', { id: 'f', 'aria-label': 'Sign in' }, [
        el('select', { id: 'plan', 'aria-label': 'Plan' }, [
            el('option', { value: 'free', selected: '' }, [], 'Free'),
            el('option', { value: 'pro' }, [], 'Pro'),
        ]),
    ]);
    const b = fromElement(form, { act: (h, v, val) => { sent.push([h, v, val]); return { ok: true }; } });
    const free = b.tree.list().find((n) => n.role === ROLES.OPTION && n.name === 'Free');
    assert.ok(free, 'the option is in the tree');
    assert.deepEqual(free.actions, [ACTIONS.SELECT]);
    assert.equal(free.value, 'free');
    assert.equal(free.selected, true);
    assert.equal(b.tree.get('dom:plan').name, 'Plan');
    // the option is actionable in BOTH lanes (the whole product)
    assert.ok(human.render(b).focusOrder.includes(free.id), 'option is in the human focus order');
    assert.ok(agent.toolCatalog(b).some((t) => t._handle === free.id), 'option has an agent tool');
    await b.act(free.id, ACTIONS.SELECT);
    assert.deepEqual(sent, [[free.id, 'select', undefined]]);
    assert.equal(human.audit(b).ok, true);
});

test('dom adapter: a table keeps its structure and the landmarks survive', () => {
    const page = el('main', { id: 'm', 'aria-label': 'Main' }, [
        el('nav', { id: 'n', 'aria-label': 'Primary' }, [el('a', { id: 'home', href: '/' }, [], 'Home')]),
        el('table', { id: 't', 'aria-label': 'Scores' }, [
            el('tr', { id: 'r1' }, [el('td', { id: 'c1' }, [], 'Ada')]),
        ]),
    ]);
    const b = fromElement(page);
    assert.equal(b.tree.get('dom:m').role, ROLES.MAIN);
    assert.equal(b.tree.get('dom:n').role, ROLES.NAVIGATION);
    assert.equal(b.tree.get('dom:t').role, ROLES.TABLE);
    assert.equal(b.tree.get('dom:r1').role, ROLES.TABLEROW);
    assert.equal(b.tree.get('dom:c1').role, ROLES.TABLECELL);
    // a container is named by its explicit source, never by its content
    assert.equal(b.tree.get('dom:t').name, 'Scores');
    assert.equal(b.tree.get('dom:r1').name, '');
    assert.equal(b.tree.get('dom:c1').name, 'Ada');
});

test('dom adapter: a multi-select is a listbox, and an unlabeled select is unnamed', () => {
    assert.equal(roleFor(el('select', { multiple: '' })), ROLES.LISTBOX);
    const b = fromElement(el('div', { id: 'd' }, [
        el('select', { id: 's' }, [el('option', {}, [], 'One')]),
    ]));
    assert.equal(b.tree.get('dom:s').role, ROLES.COMBOBOX);
    // N6: the audit flags the unlabeled combobox instead of naming it "One".
    assert.equal(b.tree.get('dom:s').name, '');
    assert.equal(human.audit(b).ok, false);
});

test('human lane: selected state is described and dumped', () => {
    const b = new Bridge({ name: 'pick' });
    b.tree.add(null, { id: 'ui:a', role: ROLES.OPTION, name: 'Alpha', value: 'a', selected: true });
    const rec = human.render(b).nodes.find((n) => n.id === 'ui:a');
    assert.equal(rec.selected, true);
    assert.match(human.a11yDump(b), /option "Alpha".*\(selected\)/);
});

// --- the human lane on a non-visual host: the terminal ---------------------

test('tui host: render is a text frame of the same tree', () => {
    const b = demo();
    const frame = tui.render(b, { width: 60 });
    assert.match(frame, /button "Start game"/);
    assert.match(frame, /slider "Volume" = 50/);
    // every rendered line is padded to the frame width (a fixed TUI)
    for (const line of frame.split('\n')) assert.equal(line.length, 60);
});

test('tui host: tab walks the focus order, enter runs the default action', () => {
    const b = demo();
    assert.deepEqual(tui.focusOrder(b), ['ui:start', 'ui:volume', 'ui:mute']);
    tui.key(b, 'tab');
    assert.equal(b.focusId, 'ui:start');
    const res = tui.key(b, 'enter');
    assert.equal(res.ok, true);
    assert.equal(res.action, 'activate');
    assert.equal(res.id, 'ui:start');
});

test('tui host: enter on a slider runs set_value, not activate', () => {
    const b = demo();
    tui.key(b, 'tab');
    tui.key(b, 'tab'); // -> ui:volume (a slider)
    assert.equal(b.focusId, 'ui:volume');
    const res = tui.key(b, 'enter');
    assert.equal(res.action, 'set_value');
});

test('tui host: hint names the focused node and its verbs', () => {
    const b = demo();
    tui.key(b, 'tab');
    assert.match(tui.hint(b), /button.*Start game.*activate/);
});

// ---------------------------------------------------------------------------
// The embedded binding (SPEC N27) - the third binding.
//
// A door in the same page/process as its client, behind a language boundary
// that cannot marshal structured values. The suite's boundary simulator
// below enforces ALL THREE N27 laws, so a binding that "happens to work" in
// JS cannot pass: it must work THROUGH the boundary.
// ---------------------------------------------------------------------------

import { createDoor as embedDoor, createFacade as embedFacade } from '../lib/bindings/embedded.mjs';

/**
 * A boundary that behaves like a wasm/FFI host. It enforces the three N27
 * laws so a binding cannot pass by accident:
 *   - Law 2: a non-string argument never reaches the host (an opaque handle);
 *   - Law 1: a callback's return value never crosses back (always undefined);
 *   - the only way out is a side channel the client reads in the same turn.
 */
function boundary(host) {
    let published = '';
    const call = (fn) => (raw) => {
        if (raw !== undefined && raw !== null && typeof raw !== 'string') return; // Law 2
        published = fn(raw); // the host PUBLISHES; Law 1 means it never returns
    };
    return {
        callbacks: { observe: call(host.observe), act: call(host.act), events: call(host.events) },
        read: () => published,
    };
}

test('embedded binding: a door built from a Bridge answers JSON strings (N18/N27)', () => {
    const b = demo();
    const door = embedDoor(b);
    const snap = JSON.parse(door.observe());
    assert.equal(snap.ok, true);
    assert.ok(snap.nodes.length);
    // act crosses as a JSON string and comes back as a JSON string
    const res = JSON.parse(door.act(JSON.stringify({ id: 'ui:start' })));
    assert.equal(res.ok, true);
    assert.equal(res.id, 'ui:start');
    // a scalar id is accepted too (the door normalizes)
    assert.equal(JSON.parse(door.act(JSON.stringify('ui:start'))).ok, true);
    // a bad payload refuses honestly, never throws
    const bad = JSON.parse(door.act('not json at all {{{'));
    assert.equal(bad.ok, false);
    assert.match(bad.reason, /payload/);
});

test('embedded binding: a facade drives a door THROUGH a boundary (all three N27 laws)', () => {
    const b = demo();
    const wire = boundary(embedDoor(b));
    const facade = embedFacade({ callbacks: wire.callbacks, read: wire.read });
    const snap = facade.observe();
    assert.equal(snap.ok, true);
    assert.ok(snap.nodes.length);
    const res = facade.act('ui:start');
    assert.equal(res.ok, true);
    assert.equal(res.id, 'ui:start');
    const ev = facade.events(-1);
    assert.equal(ev.ok, true);
    assert.ok(Array.isArray(ev.events));
});

test('embedded binding: a callback that returns a value and never publishes is an honest refusal', () => {
    // Law 1 in its purest form: a host that RETURNS its result instead of
    // publishing it yields nothing, so the facade must refuse - never hand
    // back undefined and pretend it worked.
    const facade = embedFacade({
        callbacks: { observe: () => JSON.stringify({ ok: true, nodes: [] }) },
        read: () => '',
    });
    const res = facade.observe();
    assert.equal(res.ok, false);
    assert.match(res.reason, /published no observe result/);
});

test('embedded binding: a missing callback and a throwing callback both refuse by name', () => {
    const missing = embedFacade({ callbacks: {}, read: () => '{}' });
    assert.match(missing.observe().reason, /no "observe" callback/);
    const throwing = embedFacade({
        callbacks: { act: () => { throw new Error('boom'); } },
        read: () => '{}',
    });
    const res = throwing.act('ui:start');
    assert.equal(res.ok, false);
    assert.match(res.reason, /"act" callback threw: boom/);
});

test('embedded binding: malformed published JSON refuses, never throws', () => {
    const facade = embedFacade({ callbacks: { observe: () => {} }, read: () => '{not json' });
    const res = facade.observe();
    assert.equal(res.ok, false);
    assert.match(res.reason, /malformed JSON/);
});

test('embedded binding: a callback that dies without publishing never returns the PREVIOUS result', () => {
    // The side channel is stateful: it holds the last publish until the next
    // one overwrites it. A host callback that dies mid-run publishes nothing,
    // so without invalidation the facade would hand back the PREVIOUS result
    // and report success for an action that never ran -- an agent would
    // believe its click landed. This is the stale-read defect.
    let published = '';
    let actAlive = true;
    const facade = embedFacade({
        callbacks: {
            observe: () => { published = JSON.stringify({ ok: true, frame: 42, in_world: true }); },
            act: () => { if (actAlive) published = JSON.stringify({ ok: true, acted: 'yes' }); },
        },
        read: () => published,
        clear: () => { published = undefined; },
    });

    const first = facade.observe();
    assert.equal(first.ok, true);
    assert.equal(first.frame, 42);

    // The act hook dies (a host-side error mid-callback: nothing published).
    actAlive = false;
    const acted = facade.act('ui:Start');
    assert.equal(acted.ok, false, 'a dead act must not report the observe snapshot as success');
    assert.match(acted.reason, /published no act result/);
    assert.equal(acted.frame, undefined, 'the stale observe frame must not leak through');
});

test('embedded binding: two identical observes are both fresh (invalidate, do not compare)', () => {
    // Value comparison cannot distinguish "fresh" from "stale": a second poll
    // that returns the same snapshot is legitimate. Clearing before the call
    // is what makes freshness knowable.
    let published = '';
    let calls = 0;
    const facade = embedFacade({
        callbacks: {
            observe: () => { calls++; published = JSON.stringify({ ok: true, frame: 7 }); },
        },
        read: () => published,
        clear: () => { published = undefined; },
    });
    const a = facade.observe();
    const b = facade.observe();
    assert.equal(a.ok, true);
    assert.equal(b.ok, true);
    assert.equal(calls, 2, 'both calls must reach the host');
});

test('embedded binding: a dead see callback never returns the previous capture', async () => {
    // see() is the one primitive that may publish ASYNCHRONOUSLY (a capture
    // renders a frame), but it reads the same stateful side channel -- so it
    // must invalidate too, or a dead capture hands back the last image.
    let published = '';
    let seeAlive = true;
    const facade = embedFacade({
        callbacks: {
            observe: () => { published = JSON.stringify({ ok: true, frame: 1 }); },
            see: () => { if (seeAlive) published = JSON.stringify({ ok: true, png: 'a.png' }); },
        },
        read: () => published,
        clear: () => { published = undefined; },
    });
    assert.equal(facade.observe().frame, 1);
    const shot = await facade.see();
    assert.equal(shot.ok, true);
    assert.equal(shot.png, 'a.png');

    seeAlive = false;
    const dead = await facade.see();
    assert.equal(dead.ok, false, 'a dead capture must not return the previous image');
    assert.equal(dead.png, undefined);
});

test('embedded binding: a throwing invalidator does not fail the call', () => {
    const facade = embedFacade({
        callbacks: { observe: () => {} },
        read: () => '',
        clear: () => { throw new Error('nope'); },
    });
    const res = facade.observe();
    assert.equal(res.ok, false);
    assert.match(res.reason, /published no observe result/);
});

test('embedded binding: no side channel is an honest refusal', () => {
    const facade = embedFacade({ callbacks: { observe: () => {} } });
    const res = facade.observe();
    assert.equal(res.ok, false);
    assert.match(res.reason, /no side channel/);
});

test('embedded binding: waitFor polls observe and times out honestly (N3)', async () => {
    const b = demo();
    const host = embedDoor(b);
    let published = '';
    const facade = embedFacade({
        callbacks: {
            observe: (raw) => { published = host.observe(raw); },
            act: (raw) => { published = host.act(raw); },
        },
        read: () => published,
    });
    const hit = await facade.waitFor((snap) => snap.nodes.some((n) => n.id === 'ui:start'), 200);
    assert.equal(hit.ok, true);
    const miss = await facade.waitFor({ focus: 'nope' }, 60);
    assert.equal(miss.ok, false);
    assert.equal(miss.reason, 'timeout');
});

test('embedded binding: a REFUSAL snapshot never satisfies a predicate (N3)', async () => {
    // A dead door answers {ok:false, reason} -- a snapshot with NO fields. A
    // shallow match against {in_world:false} used to succeed on
    // `undefined === false`, so waitFor resolved ok:true while the game was
    // not running: a false success on the one verb an agent uses to WAIT.
    const facade = embedFacade({
        callbacks: { observe: () => { published = JSON.stringify({ ok: false, reason: 'driver missing' }); } },
        read: () => published,
    });
    let published = '';
    // An EMPTY predicate matches everything (the loop body never runs), so a
    // refusal snapshot satisfied it and waitFor resolved ok:true at once.
    const refused = await facade.waitFor({}, 80);
    assert.equal(refused.ok, false, 'a refusal must never resolve as success');
    assert.equal(refused.reason, 'timeout');
    const refusedField = await facade.waitFor({ in_world: false }, 80);
    assert.equal(refusedField.ok, false);
});

test('embedded binding: the eyes are optional and honest (N22)', async () => {
    const blind = embedFacade({ callbacks: { observe: () => {} }, read: () => '{}' });
    const res = await blind.see({ label: 'x' });
    assert.equal(res.ok, false);
    assert.match(res.reason, /no eyes/);
    assert.equal(blind.canSee, false);

    const sighted = embedFacade({
        callbacks: { see: (raw) => JSON.stringify({ ok: true, path: '/tmp/x.png' }) },
        read: () => '',
    });
    assert.equal(sighted.canSee, true);
    const shot = await sighted.see({ label: 'x' });
    assert.equal(shot.ok, true);
    assert.equal(shot.path, '/tmp/x.png');
});

test('embedded binding: DoorClient drives an embedded facade like any other door', async () => {
    // The point of the third binding: a brain never learns whether the world
    // is local, embedded, or remote - the SAME DoorClient code drives it.
    const wire = boundary(embedDoor(demo()));
    const facade = embedFacade({ callbacks: wire.callbacks, read: wire.read });
    const client = new DoorClient({ embedded: facade });
    assert.equal(client.inProcess, true);
    assert.equal(client.remote, false);
    const snap = await client.observe();
    assert.ok(snap.nodes.length);
    const found = await client.find({ role: ROLES.BUTTON, name: 'start' });
    assert.equal(found.id, 'ui:start');
    const res = await client.act('ui:start');
    assert.equal(res.ok, true);
    const cat = await client.catalog();
    assert.equal(cat.ok, true);
    assert.ok(cat.tools.length >= 3);
});
