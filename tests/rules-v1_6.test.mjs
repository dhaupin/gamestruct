// tests/rules-v1_6.test.mjs — SPEC v1.6: the predicate vocabulary (N34), the
// approval gate (N35), the bounded data-URL capture (N23) and the embedded
// bundle builder (N27, the tool).
//
// Each rule ships with the test that fails without it.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { Bridge, DATA_URL_MAX } from '../lib/bridge.mjs';
import { ROLES, ACTIONS } from '../lib/roles.mjs';
import { awaitingApproval, isAwaitingApproval, AWAITING_APPROVAL } from '../lib/approval.mjs';
import { evaluatePredicate, predicateKeys, CORE_PREDICATES } from '../lib/predicates.mjs';
import { bundleEmbedded } from '../lib/bundle.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BIN = path.join(ROOT, 'bin', 'gamestruct.mjs');

const PNG_1PX = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

function demo() {
    const b = new Bridge({ name: 'demo' });
    b.tree.add(null, { id: 'ui:start', role: ROLES.BUTTON, name: 'Start game' });
    b.tree.add(null, { id: 'ui:volume', role: ROLES.SLIDER, name: 'Volume', value: 50, min: 0, max: 100 });
    b.tree.add(null, { id: 'ui:note', role: ROLES.TEXT, name: 'Welcome', value: 'Press start' });
    b.on('ui:start', { activate: () => 'starting' });
    b.on('ui:volume', { set_value: (v) => v });
    return b;
}

// ---- N34: the predicate vocabulary ----------------------------------------

test('N34: the core predicate keys evaluate over the snapshot', () => {
    const snap = demo().observe();
    assert.equal(evaluatePredicate(snap, { handle_present: 'ui:start' }), true);
    assert.equal(evaluatePredicate(snap, { handle_present: 'ui:nope' }), false);
    assert.equal(evaluatePredicate(snap, { handle_absent: 'ui:nope' }), true);
    assert.equal(evaluatePredicate(snap, { handle_absent: 'ui:start' }), false);
    assert.equal(evaluatePredicate(snap, { text_contains: 'start' }), true, 'names match case-insensitively');
    assert.equal(evaluatePredicate(snap, { text_contains: 'press' }), true, 'values match too');
    assert.equal(evaluatePredicate(snap, { text_contains: 'zzz' }), false);
    assert.equal(evaluatePredicate(snap, { value_equals: { handle: 'ui:volume', value: 50 } }), true);
    assert.equal(evaluatePredicate(snap, { value_equals: { handle: 'ui:volume', value: 51 } }), false);
    assert.equal(evaluatePredicate(snap, { role_present: ROLES.SLIDER }), true);
    assert.equal(evaluatePredicate(snap, { role_present: ROLES.DIALOG }), false);
    assert.equal(evaluatePredicate(snap, { summary: { nodes: 4 } }), true, 'root + 3 nodes');
    assert.equal(evaluatePredicate(snap, { summary: { nodes: 5 } }), false);
    // N28's shallow field match is unchanged.
    assert.equal(evaluatePredicate(snap, { surface: 'demo' }), true);
});

test('N34: a refusal snapshot never satisfies a predicate, and an unknown key times out honestly', async () => {
    assert.equal(evaluatePredicate({ ok: false, reason: 'door down' }, { surface: 'demo' }), false);
    assert.equal(evaluatePredicate(null, {}), false);
    const b = demo();
    const res = await b.waitFor({ not_a_key: true }, 60);
    assert.equal(res.ok, false);
    assert.equal(res.reason, 'timeout', 'an unknown key must not resolve falsely');
});

test('N34: observe advertises the predicate vocabulary (N29 travels with it)', () => {
    const snap = demo().observe();
    assert.ok(Array.isArray(snap.predicates));
    for (const key of CORE_PREDICATES) assert.ok(snap.predicates.includes(key), 'missing ' + key);
    assert.ok(snap.predicates.includes('surface'), 'a shallow snapshot field is advertised');
    assert.ok(!snap.predicates.includes('predicates'), 'the advertisement does not advertise itself');
    assert.deepEqual(
        predicateKeys({ surface: 'x', nodes: [], frame: 2 }).sort(),
        ['event', 'frame', 'handle_absent', 'handle_present', 'role_present', 'summary', 'surface', 'text_contains', 'value_equals'].sort(),
    );
    assert.ok(!predicateKeys({ nodes: [] }).includes('nodes'), 'a non-scalar field is not advertised');
});

test('N34: waitFor resolves on a change and on an event', async () => {
    const b = demo();
    // A live host re-ingests its state after an act; the test does the same so
    // the tree the predicate reads is the tree the act produced.
    b.on('ui:volume', { set_value: (v) => { b.tree.get('ui:volume').value = v; return v; } });
    const changed = b.waitFor({ value_equals: { handle: 'ui:volume', value: 75 } }, 1000);
    setTimeout(() => b.act('ui:volume', ACTIONS.SET_VALUE, 75), 10);
    const res = await changed;
    assert.equal(res.ok, true);

    const evented = b.waitFor({ event: 'change' }, 1000);
    setTimeout(() => b.act('ui:start'), 10);
    const ev = await evented;
    assert.equal(ev.ok, true, 'the event key reads the ring from the wait cursor');
});

// ---- N35: the approval gate ----------------------------------------------

test('N35: a gated act refuses with a token, parks, and the human decides', async () => {
    const b = demo();
    b.on('ui:start', { activate: () => awaitingApproval({ token: 'a1', handle: 'ui:start', verb: 'activate', summary: 'Start the game?' }) });

    const waiting = b.waitFor({ event: 'approval' }, 2000);
    const refused = b.act('ui:start');
    assert.equal(refused.ok, false);
    assert.equal(refused.reason, AWAITING_APPROVAL);
    assert.equal(isAwaitingApproval(refused), true);
    assert.deepEqual(b.pending().map((p) => p.token), ['a1']);

    let resolved = null;
    b.onApproval((detail) => { resolved = detail; return 'ran'; });
    const decided = b.approve('a1', { by: 'cairn' });
    assert.equal(decided.ok, true);
    assert.equal(decided.decision, 'approve');
    assert.equal(decided.result, 'ran');
    assert.equal(resolved.token, 'a1');
    assert.equal(b.pending().length, 0);

    const ev = await waiting;
    assert.equal(ev.ok, true, 'wait_for({event:"approval"}) resolves on the decision');
    const last = b.events(-1).events.at(-1);
    assert.equal(last.kind, 'approval');
    assert.equal(last.detail.token, 'a1');
    assert.equal(last.detail.by, 'cairn');
});

test('N35: parking is not the decision, and a rejection carries its reason', async () => {
    const b = demo();
    b.on('ui:start', { activate: () => awaitingApproval({ token: 't1', handle: 'ui:start' }) });
    const waiting = b.waitFor({ event: 'approval' }, 2000);
    b.act('ui:start');
    // The park event is a DIFFERENT kind, so the wait is still pending.
    const parked = b.events(-1).events.filter((e) => e.kind === 'approval_parked');
    assert.equal(parked.length, 1);
    const rejected = b.reject('t1', { by: 'cairn', reason: 'not now' });
    assert.equal(rejected.ok, true);
    assert.equal(rejected.reason, 'not now');
    assert.equal((await waiting).ok, true);
});

test('N35: an approval needs a token; an unknown token refuses', () => {
    assert.equal(awaitingApproval({}).ok, false);
    assert.match(awaitingApproval({}).reason, /token/);
    assert.equal(isAwaitingApproval({ ok: false, reason: 'nope' }), false);
    const b = demo();
    assert.equal(b.park({}).ok, false);
    assert.equal(b.park({ token: 'x' }).ok, true);
    assert.equal(b.park({ token: 'x' }).ok, false, 'a token parks once');
    assert.equal(b.approve('nope').ok, false);
});

test('N35: a refusal does not record a change event', () => {
    const b = demo();
    b.on('ui:start', { activate: () => awaitingApproval({ token: 'z', handle: 'ui:start' }) });
    const before = b.events(-1).events.filter((e) => e.kind === 'change').length;
    b.act('ui:start');
    const after = b.events(-1).events.filter((e) => e.kind === 'change').length;
    assert.equal(after, before, 'a gated act is a refusal, not a change');
});

// ---- N23: a bounded data: URL capture ------------------------------------

test('N23: a small image data URL is a lawful capture; the MCP tool carries it', async () => {
    const b = new Bridge({ name: 'canvas', see: async () => ({ ok: true, url: PNG_1PX, mime: 'image/png', width: 1, height: 1 }) });
    const shot = await b.see({ label: 'canvas' });
    assert.equal(shot.ok, true);
    assert.equal(shot.url, PNG_1PX);
    assert.equal(shot.mime, 'image/png');
    const { createHandler } = await import('../lib/bindings/mcp.mjs');
    const mcp = createHandler(b);
    const res = await mcp({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'see', arguments: {} } });
    assert.equal(res.result.isError, false);
    const payload = JSON.parse(res.result.content[0].text);
    assert.equal(payload.url, PNG_1PX, 'the MCP see tool carries the data URL unchanged');
});

test('N23: a non-image or oversized data URL is refused by name', async () => {
    const html = new Bridge({ name: 'x', see: async () => ({ ok: true, url: 'data:text/html;base64,PGI+' }) });
    const r1 = await html.see();
    assert.equal(r1.ok, false);
    assert.match(r1.reason, /data:image/);

    const huge = new Bridge({ name: 'x', see: async () => ({ ok: true, url: 'data:image/png;base64,' + 'A'.repeat(DATA_URL_MAX) }) });
    const r2 = await huge.see();
    assert.equal(r2.ok, false);
    assert.match(r2.reason, /ceiling/);
});

test('N23: a scriptable image type is refused -- an svg is a document, not an image', async () => {
    // An `image/svg+xml` data URL passes the "is it an image?" shape test and
    // still executes: SVG carries <script> and event handlers, so following it
    // runs the world's markup in the client's origin. Refused by name.
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>';
    for (const url of [
        'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64'),
        'data:image/svg;base64,' + Buffer.from(svg).toString('base64'),
        'DATA:IMAGE/SVG+XML;BASE64,' + Buffer.from(svg).toString('base64'),
    ]) {
        const b = new Bridge({ name: 'x', see: async () => ({ ok: true, url }) });
        const res = await b.see();
        assert.equal(res.ok, false, 'an svg capture is refused: ' + url.slice(0, 24));
        assert.match(res.reason, /svg/i);
        assert.equal(res.url, undefined, 'and the client is never handed the URL');
    }
    // A raster image is still lawful, so the refusal is about the TYPE.
    const png = new Bridge({ name: 'x', see: async () => ({ ok: true, url: PNG_1PX }) });
    assert.equal((await png.see()).ok, true, 'a png data URL still passes');
});

test('N23: whitespace cannot launder a script or document URL', async () => {
    // A browser strips leading C0 controls and spaces, and removes tabs and
    // newlines inside a scheme, so a padded value is still live.
    for (const url of [
        ' javascript:alert(1)',
        '\njavascript:alert(1)',
        '\tjavascript:alert(1)',
        'java\nscript:alert(1)',
        '  data:text/html;base64,PGI+',
        'data:image/png;base64,AAAA ',
        'vbscript:msgbox(1)\u0000',
    ]) {
        const b = new Bridge({ name: 'x', see: async () => ({ ok: true, url }) });
        const res = await b.see();
        assert.equal(res.ok, false, 'refused: ' + JSON.stringify(url));
        assert.match(res.reason, /whitespace|script|data:image/);
    }
});

test('N23: a path descriptor is unchanged (a filesystem host is unaffected)', async () => {
    const b = new Bridge({ name: 'x', see: async () => ({ ok: true, path: '/tmp/frame.png', bytes: 12 }) });
    const res = await b.see();
    assert.equal(res.ok, true);
    assert.equal(res.path, '/tmp/frame.png');
});

// ---- N27, the tool: the embedded bundle -----------------------------------

test('the bundle is deterministic and runs as a classic script', () => {
    const a = bundleEmbedded();
    const b = bundleEmbedded();
    assert.equal(a, b, 'two renders are byte-identical');
    assert.match(a, /^\/\/ gamestruct embedded binding \(SPEC N27\) - GENERATED, DO NOT EDIT\./);
    assert.ok(!/^\s*import\s/m.test(a), 'the bundle carries no import statement');

    const ctx = { globalThis: {} };
    vm.createContext(ctx);
    vm.runInContext(a, ctx);
    const api = ctx.globalThis.GamestructEmbedded;
    assert.equal(typeof api.createFacade, 'function');
    assert.equal(typeof api.createDoor, 'function');
    assert.match(api.version, /^\d+\.\d+\.\d+/);
});

test('the bundle drives a host behind the boundary (observe + act)', () => {
    const text = bundleEmbedded();
    const ctx = { globalThis: {} };
    vm.createContext(ctx);
    vm.runInContext(text, ctx);
    const api = ctx.globalThis.GamestructEmbedded;

    // A fake host: the callback publishes JSON on the side channel.
    const channel = { value: '' };
    const nodes = [{ id: 'ui:start', role: 'button', name: 'Start', actions: ['activate'], disabled: false }];
    const facade = api.createFacade({
        callbacks: {
            observe: () => { channel.value = JSON.stringify({ ok: true, nodes, summary: { nodes: 1, actionable: 1, live: 0, focus: null } }); },
            act: () => { channel.value = JSON.stringify({ ok: true, id: 'ui:start', verb: 'activate' }); },
        },
        read: () => channel.value,
        clear: () => { channel.value = ''; },
    });
    assert.equal(facade.observe().nodes[0].id, 'ui:start');
    assert.equal(facade.act('ui:start').ok, true);
    // A missing callback is an honest refusal, never a throw.
    assert.equal(facade.events(-1).ok, false);
});

test('the bundle carries the eyes: see decodes the host text across the boundary', async () => {
    const text = bundleEmbedded();
    const ctx = { globalThis: {} };
    vm.createContext(ctx);
    vm.runInContext(text, ctx);
    const api = ctx.globalThis.GamestructEmbedded;

    const channel = { value: '' };
    const shot = { ok: true, mode: 'image', width: 2, height: 2, bytes: 68, base64: 'iVBORw0KGgo=' };
    const asked = [];
    // A sighted host: the capture is published on the side channel as TEXT,
    // the same law as observe/act -- the boundary never hands back an object.
    const facade = api.createFacade({
        callbacks: {
            see: (opts) => {
                asked.push(JSON.parse(opts));
                channel.value = JSON.stringify(shot);
            },
        },
        read: () => channel.value,
        clear: () => { channel.value = ''; },
    });

    assert.equal(facade.canSee, true, 'a host with the hook advertises eyes');
    const got = await facade.see({ label: 'probe' });
    assert.deepEqual(asked, [{ label: 'probe' }], 'the options cross as JSON text');
    assert.equal(typeof got, 'object', 'the descriptor is decoded, never handed back as text');
    assert.equal(got.base64, shot.base64, 'the pixels survive the boundary');
    assert.equal(got.mode, 'image');

    // A same-process host may hand the JSON straight back instead of publishing.
    const direct = api.createFacade({
        callbacks: { see: () => JSON.stringify(shot) },
        read: () => '',
    });
    assert.equal((await direct.see()).base64, shot.base64, 'a returned string decodes too');
});

test('the bundle refuses a blind or malformed capture, never a fake frame', async () => {
    const text = bundleEmbedded();
    const ctx = { globalThis: {} };
    vm.createContext(ctx);
    vm.runInContext(text, ctx);
    const api = ctx.globalThis.GamestructEmbedded;

    const channel = { value: '' };
    const blind = api.createFacade({
        callbacks: { observe: () => { channel.value = JSON.stringify({ ok: true, nodes: [] }); } },
        read: () => channel.value,
        clear: () => { channel.value = ''; },
    });
    assert.equal(blind.canSee, false, 'no hook is no eyes');
    const refused = await blind.see();
    assert.equal(refused.ok, false);
    assert.match(refused.reason, /no eyes/, 'and the refusal names the reason');
    assert.equal(refused.base64, undefined, 'no pixels are invented');

    const broken = api.createFacade({
        callbacks: { see: () => { channel.value = 'not json at all'; } },
        read: () => channel.value,
        clear: () => { channel.value = ''; },
    });
    const malformed = await broken.see();
    assert.equal(malformed.ok, false, 'malformed text is a refusal, not a success');
    assert.match(malformed.reason, /malformed JSON/);
});

test('the bundle refuses module syntax it cannot carry (never a silent drop)', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-bundle-'));
    try {
        const file = path.join(dir, 'bad.mjs');
        fs.writeFileSync(file, 'export default 1;\n');
        assert.throws(() => bundleEmbedded({ entry: file }), /unsupported module syntax/);
        const remote = path.join(dir, 'remote.mjs');
        fs.writeFileSync(remote, "import { ROLES } from 'gamestruct';\nexport const x = ROLES;\n");
        assert.throws(() => bundleEmbedded({ entry: remote }), /only relative imports/);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('the CLI writes the bundle and --check catches drift', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-bundle-cli-'));
    try {
        const out = path.join(dir, 'embedded.js');
        const wrote = spawnSync(process.execPath, [BIN, 'bundle-embedded', '--out', out], { encoding: 'utf8', timeout: 30000 });
        assert.equal(wrote.status, 0, wrote.stderr);
        assert.ok(fs.existsSync(out));
        const ok = spawnSync(process.execPath, [BIN, 'bundle-embedded', '--out', out, '--check'], { encoding: 'utf8', timeout: 30000 });
        assert.equal(ok.status, 0, ok.stderr);
        fs.appendFileSync(out, '// drift\n');
        const drift = spawnSync(process.execPath, [BIN, 'bundle-embedded', '--out', out, '--check'], { encoding: 'utf8', timeout: 30000 });
        assert.equal(drift.status, 1);
        assert.match(drift.stderr, /drifted/);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('the CLI prints the predicate vocabulary a door evaluates (N34)', () => {
    const text = spawnSync(process.execPath, [BIN, 'predicates'], { encoding: 'utf8', timeout: 30000 });
    assert.equal(text.status, 0, text.stderr);
    for (const key of ['handle_present', 'handle_absent', 'text_contains', 'value_equals', 'role_present', 'event', 'summary']) {
        assert.ok(text.stdout.includes(key), 'the text list names ' + key);
    }
    const json = spawnSync(process.execPath, [BIN, 'predicates', '--json'], { encoding: 'utf8', timeout: 30000 });
    assert.equal(json.status, 0, json.stderr);
    const parsed = JSON.parse(json.stdout);
    assert.deepEqual(parsed.predicates, ['handle_present', 'handle_absent', 'text_contains', 'value_equals', 'role_present', 'event', 'summary']);
    // The list must be the same one `observe` advertises, never a second copy.
    const help = spawnSync(process.execPath, [BIN, 'help'], { encoding: 'utf8', timeout: 30000 });
    assert.ok(help.stdout.includes('predicates'), 'help names the command');
});
