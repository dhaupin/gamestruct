// tests/surface.test.mjs — the surface adapter (rows -> tree), N32.
//
// A world can enumerate what it exposes as flat rows; gamestruct folds them
// into the ONE tree. The load-bearing properties:
//   1. the handle survives unchanged (the handle law),
//   2. the hierarchy comes from the path handles (or an explicit parent),
//   3. a role/kind maps through the preset, and an explicit role wins,
//   4. one `act` function drives every declared verb (both lanes),
//   5. a refusal (sync or async) is a refusal, not a silent success.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { buildSurface, rowsToTree, rowsToNodes, bridgeFromNodes, treeFromNodes, surfaceNodes } from '../lib/surface.mjs';
import { GODOT_KINDS } from '../lib/presets/godot.mjs';
import { ROLES, ACTIONS } from '../lib/roles.mjs';
import { human, agent } from '../lib/index.mjs';

const ROWS = [
    { id: 'ui:MainMenu', kind: 'panel', name: 'Main Menu' },
    { id: 'ui:MainMenu/MenuButtons/StartButton', kind: 'button', action: 'Start Adventure' },
    { id: 'ui:MainMenu/MenuButtons/QuitButton', kind: 'button', action: 'Quit', disabled: true },
    { id: 'ui:HUD/HealthBar', kind: 'progressbar', name: 'Health', value: 80, max: 100 },
    { id: 'ui:HUD/ChatLog', role: ROLES.LOG, name: 'Chat', live: true },
    { id: 'ui:HUD/NameField', kind: 'lineedit', name: 'Character name', value: 'Rook' },
    { id: 'world:entity:42', kind: 'entity', action: 'Talk to Rook' },
];

test('rows fold into the path hierarchy, and every handle survives unchanged', () => {
    const tree = rowsToTree(ROWS, { roleMap: GODOT_KINDS, name: 'door' });
    // The path prefix mints a group, so the real UI hierarchy comes back.
    const group = tree.get('ui:MainMenu/MenuButtons');
    assert.ok(group, 'the minted MenuButtons group exists');
    assert.equal(group.role, ROLES.GROUP);
    assert.equal(group.parent, 'ui:MainMenu');
    assert.ok(group.children.includes('ui:MainMenu/MenuButtons/StartButton'));
    // The handle law: ids are the door's ids, verbatim.
    const start = tree.get('ui:MainMenu/MenuButtons/StartButton');
    assert.equal(start.id, 'ui:MainMenu/MenuButtons/StartButton');
    assert.equal(start.name, 'Start Adventure');
    assert.equal(start.parent, 'ui:MainMenu/MenuButtons');
    // A flat world handle stays under the root.
    assert.equal(tree.get('world:entity:42').parent, tree.root);
    // Read order is the row order (groups appear before their first child).
    const order = tree.list().map((n) => n.id);
    assert.ok(order.indexOf('ui:MainMenu/MenuButtons') < order.indexOf('ui:MainMenu/MenuButtons/StartButton'));
});

test('roles: an explicit role wins, a kind maps through the preset, live promotes', () => {
    const tree = rowsToTree(ROWS, { roleMap: GODOT_KINDS });
    assert.equal(tree.get('ui:MainMenu/MenuButtons/StartButton').role, ROLES.BUTTON);
    assert.equal(tree.get('ui:HUD/HealthBar').role, ROLES.PROGRESSBAR);
    assert.equal(tree.get('ui:HUD/HealthBar').value, 80);
    assert.equal(tree.get('ui:HUD/HealthBar').max, 100);
    assert.deepEqual(tree.get('ui:HUD/HealthBar').actions, [], 'a progress bar accepts no verbs');
    assert.equal(tree.get('ui:HUD/ChatLog').role, ROLES.LOG, 'the explicit role wins over no kind');
    assert.equal(tree.get('world:entity:42').role, ROLES.LISTITEM);

    const unmapped = rowsToTree([{ id: 'ui:x', kind: 'mystery', name: 'X' }]);
    assert.equal(unmapped.get('ui:x').role, ROLES.BUTTON, 'an unknown kind is still operable');

    const live = rowsToTree([{ id: 'ui:toast', kind: 'label', name: 'Saved', live: true }]);
    assert.equal(live.get('ui:toast').role, ROLES.STATUS, 'live:true promotes a non-live role');
});

test('actions: omitted derives from the role; an explicit array (even empty) is honored', () => {
    const tree = rowsToTree([
        { id: 'ui:button', role: ROLES.BUTTON, name: 'Go' },
        { id: 'ui:field', role: ROLES.TEXTBOX, name: 'Name' },
        { id: 'ui:readonly', role: ROLES.LISTITEM, name: 'Rook', actions: [] },
        { id: 'ui:custom', role: ROLES.BUTTON, name: 'Gated', actions: ['activate', 'expand'] },
    ]);
    assert.deepEqual(tree.get('ui:button').actions, [ACTIONS.ACTIVATE]);
    assert.deepEqual(tree.get('ui:field').actions, [ACTIONS.SET_VALUE]);
    assert.deepEqual(tree.get('ui:readonly').actions, [], 'an explicit empty array is a declaration');
    assert.deepEqual(tree.get('ui:custom').actions, [ACTIONS.ACTIVATE, ACTIONS.EXPAND]);
});

test('a repeated handle is skipped (first wins), never a duplicate-node throw', () => {
    const tree = rowsToTree([
        { id: 'ui:a', role: ROLES.BUTTON, name: 'First' },
        { id: 'ui:a', role: ROLES.BUTTON, name: 'Second' },
    ]);
    assert.equal(tree.get('ui:a').name, 'First');
    assert.equal(tree.size(), 2, 'root + one node');
});

test('an explicit parent wins over the path prefix', () => {
    const tree = rowsToTree([
        { id: 'ui:group', role: ROLES.GROUP, name: 'Group' },
        { id: 'world:item:1', role: ROLES.LISTITEM, name: 'Item', parent: 'ui:group' },
    ]);
    assert.equal(tree.get('world:item:1').parent, 'ui:group');
});

test('buildSurface wires ONE act function to every declared verb', async () => {
    const calls = [];
    const bridge = buildSurface({
        rows: ROWS,
        roleMap: GODOT_KINDS,
        name: 'door',
        act: (id, verb, value) => {
            calls.push([id, verb, value]);
            return { ok: true, door: 'act' };
        },
    });
    const res = await bridge.act('ui:MainMenu/MenuButtons/StartButton');
    assert.equal(res.ok, true);
    assert.deepEqual(calls, [['ui:MainMenu/MenuButtons/StartButton', ACTIONS.ACTIVATE, undefined]]);

    await bridge.act('ui:HUD/NameField', ACTIONS.SET_VALUE, 'Buffy');
    assert.deepEqual(calls[1], ['ui:HUD/NameField', ACTIONS.SET_VALUE, 'Buffy']);
});

test('a refusal — sync or async — stays a refusal and records no change', async () => {
    const sync = buildSurface({ rows: ROWS, roleMap: GODOT_KINDS, act: () => ({ ok: false, reason: 'awaiting approval' }) });
    const before = sync.events(-1).events.length;
    const a = await sync.act('ui:MainMenu/MenuButtons/StartButton');
    assert.equal(a.ok, false);
    assert.equal(a.reason, 'awaiting approval');
    assert.equal(sync.events(-1).events.length, before, 'a refused act is not a change');

    const asyncRefuse = buildSurface({ rows: ROWS, roleMap: GODOT_KINDS, act: async () => ({ ok: false, reason: 'gated' }) });
    const b = await asyncRefuse.act('ui:MainMenu/MenuButtons/StartButton');
    assert.equal(b.ok, false);
    assert.equal(b.reason, 'gated');

    const asyncThrow = buildSurface({ rows: ROWS, roleMap: GODOT_KINDS, act: async () => { throw new Error('door down'); } });
    const c = await asyncThrow.act('ui:MainMenu/MenuButtons/StartButton');
    assert.equal(c.ok, false);
    assert.match(c.reason, /door down/);
});

test('the two lanes read the same folded tree: audit, catalog, dump', () => {
    const bridge = buildSurface({ rows: ROWS, roleMap: GODOT_KINDS, act: () => ({ ok: true }) });
    const audit = human.audit(bridge);
    assert.equal(audit.ok, true, JSON.stringify(audit.problems));
    const tools = agent.toolCatalog(bridge);
    assert.ok(tools.some((t) => t._handle === 'ui:MainMenu/MenuButtons/StartButton'));
    assert.ok(!tools.some((t) => t._handle === 'ui:MainMenu/MenuButtons/QuitButton'), 'a disabled node is not a tool');
    assert.ok(tools.some((t) => t._handle === 'ui:HUD/NameField'), 'a settable control is a tool');
    assert.match(human.a11yDump(bridge), /Start Adventure/);
    // The handle is the SAME string in both lanes.
    const tool = tools.find((t) => t._handle === 'ui:MainMenu/MenuButtons/StartButton');
    assert.ok(bridge.tree.get(tool._handle));
});

test('see() is wired when a capture function is supplied, blind when not', async () => {
    const sighted = buildSurface({
        rows: ROWS,
        roleMap: GODOT_KINDS,
        see: async () => ({ ok: true, path: '/tmp/frame.png', bytes: 10 }),
    });
    assert.equal(sighted.canSee, true);
    const shot = await sighted.see({ label: 'x' });
    assert.equal(shot.ok, true);
    assert.equal(shot.path, '/tmp/frame.png');

    const blind = buildSurface({ rows: ROWS, roleMap: GODOT_KINDS });
    assert.equal(blind.canSee, false);
    assert.equal((await blind.see()).ok, false);
});

test('rowsToNodes / bridgeFromNodes round-trip the tree (the wire shape)', () => {
    const nodes = rowsToNodes(ROWS, { roleMap: GODOT_KINDS, name: 'door' });
    assert.ok(Array.isArray(nodes));
    assert.equal(nodes[0].id, 'root');
    const rebuilt = bridgeFromNodes(nodes, { act: () => ({ ok: true }) });
    assert.equal(rebuilt.tree.get('ui:MainMenu/MenuButtons/StartButton').parent, 'ui:MainMenu/MenuButtons');
    assert.deepEqual(rebuilt.tree.get('ui:HUD/NameField').actions, [ACTIONS.SET_VALUE]);
    assert.equal(rebuilt.tree.get('ui:HUD/HealthBar').value, 80);
    // An orphan attaches to the root rather than vanishing.
    const orphan = treeFromNodes([{ id: 'root', role: ROLES.REGION, name: 'r' }, { id: 'ui:lost', role: ROLES.BUTTON, name: 'Lost', parent: 'gone' }]);
    assert.equal(orphan.get('ui:lost').parent, 'root');
});

test('surfaceNodes: one resolver, in order mapNodes, nodes, rows', () => {
    const rows = [{ id: 'ui:HUD/Start', kind: 'button', role: 'button', name: 'Start game', actions: ['activate'] }];
    const nodes = [{ id: 'ui:HUD/Other', role: ROLES.BUTTON, name: 'Other', actions: ['activate'] }];

    // nodes beat rows: a door that serves the explicit contract is not re-folded.
    assert.deepEqual(surfaceNodes({ nodes, rows }, null), nodes);
    // rows are folded when nothing else describes the surface.
    const folded = surfaceNodes({ rows }, null);
    assert.ok(Array.isArray(folded));
    assert.ok(folded.some((n) => n.id === 'ui:HUD/Start'));
    // a host fold wins over both, and a fold that answers nothing falls through.
    assert.deepEqual(surfaceNodes({ nodes, rows }, () => nodes), nodes);
    assert.deepEqual(surfaceNodes({ nodes }, () => null), nodes);
    // no description at all is null, never an empty surface.
    assert.equal(surfaceNodes({ ok: true, scene: 'Login' }, null), null);
    assert.equal(surfaceNodes(null, null), null);
});
