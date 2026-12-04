/**
 * gamestruct — the self-checks.
 *
 * The bridgeworks' own truth battery: build a surface, then assert the ONE
 * tree drives BOTH lanes. This is the gate `gamestruct check` runs, and the
 * heart of the test suite. It is deliberately dependency-free so it runs in
 * any environment.
 *
 * Zero dependencies.
 */

import { Bridge } from './bridge.mjs';
import { ROLES, ACTIONS } from './roles.mjs';
import { toolCatalog, toolCall, affordances } from './profiles/agent.mjs';
import { render, audit } from './profiles/human.mjs';
import { createHandler as httpHandler, MAX_BODY } from './bindings/http.mjs';
import { createHandler as mcpHandler } from './bindings/mcp.mjs';
import { createDoor as embeddedDoor, createFacade as embeddedFacade } from './bindings/embedded.mjs';
import { fromElement } from './adapters/dom.mjs';
import { DoorClient } from './adapters/vant.mjs';
import vm from 'node:vm';
import { rowsToTree, rowsToNodes, bridgeFromNodes, surfaceNodes } from './surface.mjs';
import { evaluatePredicate } from './predicates.mjs';
import { bundleEmbedded } from './bundle.mjs';
import { GODOT_KINDS } from './presets/godot.mjs';
import { createRemoteHandler } from './mcp-stdio.mjs';

function demoBridge() {
    const bridge = new Bridge({ name: 'demo' });
    bridge.tree.add(null, { id: 'ui:start', role: ROLES.BUTTON, name: 'Start game' });
    bridge.tree.add(null, { id: 'ui:volume', role: ROLES.SLIDER, name: 'Volume', value: 50, min: 0, max: 100 });
    bridge.tree.add(null, { id: 'ui:mute', role: ROLES.CHECKBOX, name: 'Mute', checked: false });
    bridge.tree.add(null, { id: 'ui:status', role: ROLES.STATUS, name: 'Ready' });
    bridge.on('ui:start', { activate: () => 'starting' });
    bridge.on('ui:volume', { set_value: (v) => v });
    bridge.on('ui:mute', { activate: () => true });
    return bridge;
}

export async function runSelfChecks() {
    const rows = [];
    const check = (name, fn) => {
        try {
            const detail = fn();
            rows.push({ name, ok: true, detail: detail ? String(detail) : '' });
        } catch (e) {
            rows.push({ name, ok: false, detail: e && e.message ? e.message : String(e) });
        }
    };
    const acheck = async (name, fn) => {
        try {
            const detail = await fn();
            rows.push({ name, ok: true, detail: detail ? String(detail) : '' });
        } catch (e) {
            rows.push({ name, ok: false, detail: e && e.message ? e.message : String(e) });
        }
    };

    check('a tree rejects a duplicate handle', () => {
        const b = demoBridge();
        let threw = false;
        try { b.tree.add(null, { id: 'ui:start', role: ROLES.BUTTON, name: 'Dup' }); } catch { threw = true; }
        if (!threw) throw new Error('duplicate handle was accepted');
        return 'refused';
    });

    check('human lane renders an accessible name per interactive node', () => {
        const b = demoBridge();
        const r = render(b);
        if (!r.nodes.length) throw new Error('no nodes rendered');
        const unlabeled = r.nodes.filter((n) => n.focusable && !n.name);
        if (unlabeled.length) throw new Error('unlabeled focusable: ' + unlabeled.map((n) => n.id).join(','));
        return r.focusOrder.length + ' focusable';
    });

    check('human a11y audit is clean on a labeled surface', () => {
        const res = audit(demoBridge());
        if (!res.ok) throw new Error(JSON.stringify(res.problems));
        return 'clean';
    });

    check('human a11y audit catches an unlabeled button', () => {
        const b = new Bridge({ name: 'bad' });
        b.tree.add(null, { id: 'ui:oops', role: ROLES.BUTTON, name: '' });
        const res = audit(b);
        if (res.ok) throw new Error('audit missed the unlabeled button');
        return res.problems.length + ' problem(s)';
    });

    check('audit catches glyph, placeholder and duplicate names (N30)', () => {
        const b = new Bridge({ name: 'hud' });
        b.tree.add(null, { id: 'ui:g', role: ROLES.BUTTON, name: 'P' });
        b.tree.add(null, { id: 'ui:p', role: ROLES.BUTTON, name: 'Button2' });
        b.tree.add(null, { id: 'ui:a', role: ROLES.BUTTON, name: 'Say' });
        b.tree.add(null, { id: 'ui:b', role: ROLES.BUTTON, name: 'Say' });
        const res = audit(b);
        if (res.ok) throw new Error('audit missed the name defects');
        if (!res.problems.some((p) => p.id === 'ui:g' && /glyph/.test(p.problem))) throw new Error('glyph missed');
        if (!res.problems.some((p) => p.id === 'ui:p' && /engine-generated/.test(p.problem))) throw new Error('placeholder missed');
        if (!res.problems.some((p) => p.id === 'ui:a' && /also: ui:b/.test(p.problem))) throw new Error('duplicate partner missed');
        const allowed = audit(b, { allowDuplicates: [['ui:a', 'ui:b']] });
        if (allowed.problems.some((p) => /duplicate/.test(p.problem))) throw new Error('the declared pair was not allowed');
        return res.problems.length + ' problem(s)';
    });

    await acheck('the audit runner grades a surface and refuses a missing one (N31)', async () => {
        const { runAudit } = await import('./audit-runner.mjs');
        const bad = new Bridge({ name: 'bad' });
        bad.tree.add(null, { id: 'ui:say', role: ROLES.BUTTON, name: 'Say' });
        bad.tree.add(null, { id: 'ui:say2', role: ROLES.BUTTON, name: 'Say' });
        const failed = await runAudit({ bridge: bad });
        if (failed.exitCode !== 1) throw new Error('expected exit 1, got ' + failed.exitCode);
        const none = await runAudit({});
        if (none.exitCode !== 2) throw new Error('expected exit 2, got ' + none.exitCode);
        return '1 then 2';
    });

    await acheck('the eyes adapter normalizes a capture and refuses an unbound one (N22-N24)', async () => {
        const { createSeeAdapter } = await import('./adapters/eyestruct.mjs');
        const sighted = new Bridge({
            name: 'eyes',
            see: createSeeAdapter({
                viewport: '800x600',
                spot: async () => ({ file: 'labs/.eyes-candidates/spot-x_1.png', bytes: 10, elementsMapped: 2 }),
            }),
        });
        const res = await sighted.see({ url: 'http://127.0.0.1:1/' });
        if (!res.ok || res.width !== 800 || res.elements !== 2 || res.mime !== 'image/png') {
            throw new Error('the adapter did not normalize the eyestruct receipt');
        }
        // eyestruct 1.4.0: a bound session is captured through the same spot.
        const live = new Bridge({
            name: 'live',
            see: createSeeAdapter({
                session: 'http://127.0.0.1:9222',
                spot: async (o) => {
                    if (!o.session) throw new Error('the session did not reach spot');
                    return { file: 'labs/.eyes-candidates/spot-live_1.png', bytes: 2048, elementsMapped: 5, url: 'http://127.0.0.1:8138/', viewport: '1280x800' };
                },
            }),
        });
        const seen = await live.see({ label: 'world' });
        if (!seen.ok || seen.elements !== 5 || seen.width !== 1280 || seen.url !== 'http://127.0.0.1:8138/') {
            throw new Error('a bound live session did not normalize');
        }
        const blind = new Bridge({ name: 'blind', see: createSeeAdapter({ spot: null }) });
        const refused = await blind.see({ url: 'http://127.0.0.1:1/' });
        if (refused.ok !== false || !/no spot is bound/.test(refused.reason)) {
            throw new Error('an unbound adapter did not refuse by name');
        }
        return 'normalized, live, then refused';
    });

    check('agent lane builds one tool per actionable node', () => {
        const b = demoBridge();
        const tools = toolCatalog(b);
        const actionable = b.tree.list().filter((n) => !n.disabled && n.actions.length).length;
        if (tools.length !== actionable) throw new Error('tools ' + tools.length + ' != actionable ' + actionable);
        return tools.length + ' tools';
    });

    await acheck('agent tool call dispatches onto the same act()', async () => {
        const b = demoBridge();
        const tools = toolCatalog(b);
        const start = tools.find((t) => t._handle === 'ui:start');
        if (!start) throw new Error('no tool for ui:start');
        const res = await toolCall(b, start.name, { verb: 'activate' });
        if (!res.ok) throw new Error(res.reason);
        return 'ui:start via ' + start.name;
    });

    check('affordances list matches the interactive nodes', () => {
        const b = demoBridge();
        const aff = affordances(b);
        if (aff.length !== 3) throw new Error('expected 3 affordances, got ' + aff.length);
        return aff.length + ' affordances';
    });

    check('act refuses an unknown handle', () => {
        const b = demoBridge();
        const res = b.act('ui:nope');
        if (res.ok) throw new Error('unknown handle was accepted');
        return res.reason;
    });

    check('act refuses a verb the node does not accept', () => {
        const b = demoBridge();
        const res = b.act('ui:start', ACTIONS.SET_VALUE, 1);
        if (res.ok) throw new Error('set_value on a button was accepted');
        return res.reason;
    });

    check('act records a change event on the ring', () => {
        const b = demoBridge();
        b.act('ui:volume', ACTIONS.SET_VALUE, 75);
        const ev = b.events(-1).events;
        if (!ev.some((e) => e.kind === 'change' && e.detail.id === 'ui:volume')) {
            throw new Error('no change event recorded');
        }
        return ev.length + ' events';
    });

    check('events(since) resumes from a cursor', () => {
        const b = demoBridge();
        b.act('ui:start');
        const cursor = b.ring.frame;
        b.act('ui:mute');
        const after = b.events(cursor).events;
        if (after.length !== 1) throw new Error('expected 1 new event, got ' + after.length);
        return 'cursor ' + cursor;
    });

    await acheck('mcp binding initializes + lists + calls', async () => {
        const b = demoBridge();
        const handle = mcpHandler(b);
        const init = await handle({ id: 1, method: 'initialize' });
        if (!init.result || !init.result.serverInfo) throw new Error('initialize failed');
        const list = await handle({ id: 2, method: 'tools/list' });
        if (!list.result.tools.length) throw new Error('no tools listed');
        const start = list.result.tools.find((t) => t._handle === 'ui:start');
        const call = await handle({ id: 3, method: 'tools/call', params: { name: start.name, arguments: { verb: 'activate' } } });
        if (call.result.isError) throw new Error('tools/call errored');
        return 'init+list+call';
    });

    await acheck('a blind surface refuses see() honestly (no fake image)', async () => {
        const b = demoBridge();
        const res = await b.see();
        if (res.ok) throw new Error('a blind bridge claimed to see');
        if (!/no eyes/.test(res.reason)) throw new Error('wrong reason: ' + res.reason);
        if (toolCatalog(b).some((t) => t.name === 'see')) throw new Error('a blind bridge advertised the see tool');
        return res.reason;
    });

    await acheck('a sighted surface answers see() and advertises the see tool', async () => {
        const b = demoBridge();
        b.onSee((opts) => ({ path: '/tmp/frame-' + (opts.label || 'x') + '.png', bytes: 4096, width: 320, height: 200 }));
        if (!b.canSee) throw new Error('canSee is false after onSee');
        const tool = toolCatalog(b).find((t) => t.name === 'see');
        if (!tool) throw new Error('the see tool was not advertised');
        const res = await b.see({ label: 'boot' });
        if (!res.ok || !res.path) throw new Error('see returned no capture');
        if (res.mime !== 'image/png') throw new Error('wrong mime: ' + res.mime);
        // Seeing lands on the ring (not a silent side effect).
        if (!b.events(-1).events.some((e) => e.detail && e.detail.field === 'see')) {
            throw new Error('no see event recorded');
        }
        return res.path;
    });

    await acheck('see() over the mcp tool call lands on bridge.see()', async () => {
        const b = demoBridge();
        b.onSee(() => ({ path: '/tmp/eyes.png', bytes: 2048 }));
        const handle = mcpHandler(b);
        const call = await handle({ id: 4, method: 'tools/call', params: { name: 'see', arguments: { label: 'hi' } } });
        if (call.result.isError) throw new Error('see tool call errored: ' + JSON.stringify(call.result));
        const payload = JSON.parse(call.result.content[0].text);
        if (!payload.path) throw new Error('see tool call returned no path');
        return payload.path;
    });

    check('the SAME handle drives both lanes', () => {
        const b = demoBridge();
        const inHuman = render(b).focusOrder.includes('ui:start');
        const inAgent = toolCatalog(b).some((t) => t._handle === 'ui:start');
        if (!inHuman || !inAgent) throw new Error('handle missing from a lane');
        return 'ui:start in both';
    });

    check('a rows surface is one tree, and both lanes agree on it (N32)', () => {
        // The v1.5 shape: a door hands over a flat row list, never a tree.
        // The fold must produce the SAME handles the human lane reads and the
        // agent lane calls -- the two-lane promise does not depend on which
        // shape the host happened to serve.
        const rows = [
            { id: 'ui:HUD/Start', kind: 'button', role: 'button', name: 'Start game', actions: ['activate'] },
            { id: 'ui:HUD/Status', kind: 'label', role: 'status', name: 'Ready', live: true },
        ];
        const nodes = rowsToNodes(rows, { name: 'hud' });
        const b = bridgeFromNodes(nodes, { act: () => ({ ok: true }) });
        const inHuman = render(b).focusOrder.includes('ui:HUD/Start');
        const inAgent = toolCatalog(b).some((t) => t._handle === 'ui:HUD/Start');
        if (!inHuman || !inAgent) throw new Error('the folded handle is missing from a lane');
        const resolved = surfaceNodes({ ok: true, surface: 'hud', rows });
        const ids = new Set(nodes.map((n) => n.id));
        if (!resolved || resolved.length !== nodes.length || !resolved.every((n) => ids.has(n.id))) {
            throw new Error('surfaceNodes disagreed with rowsToNodes');
        }
        return 'ui:HUD/Start in both, ' + resolved.length + ' nodes';
    });

    await acheck('waitFor resolves when a predicate holds', async () => {
        const b = demoBridge();
        const p = b.waitFor((snap) => snap.summary.actionable >= 3, 200);
        b.act('ui:start');
        const res = await p;
        if (!res.ok) throw new Error(res.reason);
        return 'resolved at frame ' + res.frame;
    });

    await acheck('waitFor times out honestly', async () => {
        const b = demoBridge();
        const res = await b.waitFor((snap) => snap.summary.nodes > 9999, 80);
        if (res.ok) throw new Error('impossible predicate resolved');
        if (res.reason !== 'timeout') throw new Error('wrong reason: ' + res.reason);
        return 'timeout';
    });

    await acheck('http binding serves observe/act/events', async () => {
        const b = demoBridge();
        const handle = httpHandler(b);
        const obs = await handle({ method: 'GET', url: '/observe' });
        if (obs.status !== 200 || !obs.body.nodes.length) throw new Error('observe failed');
        const act = await handle({ method: 'POST', url: '/act', body: { id: 'ui:start' } });
        if (act.status !== 200 || !act.body.ok) throw new Error('act failed');
        const ev = await handle({ method: 'GET', url: '/events?since=-1' });
        if (ev.status !== 200 || !ev.body.events.length) throw new Error('events failed');
        return 'three routes';
    });

    await acheck('embedded binding carries text and publishes (N27)', async () => {
        const b = demoBridge();
        const door = embeddedDoor(b);
        // The host half answers JSON strings, never objects.
        if (typeof door.observe() !== 'string') throw new Error('observe did not answer text');
        if (JSON.parse(door.observe()).nodes.length === 0) throw new Error('empty snapshot');
        // The client half reads the published text back into objects.
        let published = '';
        const facade = embeddedFacade({
            callbacks: {
                observe: () => { published = door.observe(); },
                act: (raw) => { published = door.act(raw); },
            },
            read: () => published,
        });
        const snap = facade.observe();
        if (!snap.ok || !snap.nodes.length) throw new Error('facade observe failed');
        const res = facade.act('ui:start');
        if (!res.ok || res.id !== 'ui:start') throw new Error('facade act failed');
        return 'text in, published out';
    });

    await acheck('embedded binding refuses honestly with no side channel', async () => {
        const facade = embeddedFacade({ callbacks: { observe: () => {} } });
        const res = facade.observe();
        if (res.ok) throw new Error('a door with no side channel claimed success');
        if (!/no side channel/.test(res.reason)) throw new Error('wrong reason: ' + res.reason);
        return 'refused';
    });

    await acheck('http binding refuses a bad token', async () => {
        const b = demoBridge();
        const handle = httpHandler(b, { token: 'secret' });
        const res = await handle({ method: 'GET', url: '/observe', headers: {} });
        if (res.status !== 401) throw new Error('expected 401, got ' + res.status);
        const good = await handle({ method: 'GET', url: '/observe', headers: { authorization: 'Bearer secret' } });
        if (good.status !== 200) throw new Error('good token refused');
        return 'fail-closed';
    });

    check('dom adapter: a select exposes its options to both lanes', () => {
        const el = (tag, attrs = {}, kids = [], text = '') => ({
            tagName: tag,
            attributes: attrs,
            children: kids,
            textContent: text,
            getAttribute(n) { return attrs[n] != null ? attrs[n] : null; },
        });
        const b = fromElement(el('form', { id: 'f', 'aria-label': 'Form' }, [
            el('select', { id: 's', 'aria-label': 'Plan' }, [
                el('option', { value: 'free', selected: '' }, [], 'Free'),
                el('option', { value: 'pro' }, [], 'Pro'),
            ]),
        ]));
        const opts = b.tree.list().filter((n) => n.role === ROLES.OPTION);
        if (opts.length !== 2) throw new Error('expected 2 options, got ' + opts.length);
        if (!opts.every((o) => o.actions.includes(ACTIONS.SELECT))) throw new Error('an option is not selectable');
        if (!render(b).focusOrder.includes(opts[0].id)) throw new Error('an option is missing from the human lane');
        if (!toolCatalog(b).some((t) => t._handle === opts[0].id)) throw new Error('an option is missing from the agent lane');
        if (!audit(b).ok) throw new Error(JSON.stringify(audit(b).problems));
        return opts.length + ' options';
    });

    check('observe advertises whether the surface has eyes (N29)', () => {
        const b = demoBridge();
        if (b.observe().canSee !== false) throw new Error('a blind bridge claimed canSee');
        b.onSee(() => ({ path: '/tmp/frame.png' }));
        if (b.observe().canSee !== true) throw new Error('a sighted bridge did not advertise canSee');
        return 'canSee travels';
    });

    await acheck('a remote wait_for refuses a function predicate (N28)', async () => {
        let called = false;
        const client = new DoorClient({
            url: 'http://door.example',
            fetch: async () => { called = true; return { ok: true, json: async () => ({ ok: true }) }; },
        });
        const res = await client.waitFor(() => true, 10);
        if (res.ok) throw new Error('a function predicate was accepted');
        if (called) throw new Error('the door was contacted');
        if (!/function predicate/.test(res.reason || '')) throw new Error('wrong reason: ' + res.reason);
        return 'refused';
    });

    await acheck('a remote catalog never advertises eyes the door lacks (N29)', async () => {
        const nodes = [{ id: 'ui:x', role: ROLES.BUTTON, name: 'X', actions: [ACTIONS.ACTIVATE], disabled: false }];
        const fetchFor = (canSee) => async () => ({ ok: true, json: async () => ({ ok: true, canSee, nodes }) });
        const blind = new DoorClient({ url: 'http://door.example', fetch: fetchFor(false) });
        if ((await blind.catalog()).tools.some((t) => t.name === 'see')) throw new Error('a blind door advertised the see tool');
        const sighted = new DoorClient({ url: 'http://door.example', fetch: fetchFor(true) });
        if (!(await sighted.catalog()).tools.some((t) => t.name === 'see')) throw new Error('a sighted door hid the see tool');
        return 'capability honoured';
    });

    check('a row list folds into a path tree with unchanged handles (N32)', () => {
        const tree = rowsToTree([
            { id: 'ui:Menu/Start', kind: 'button', action: 'Start' },
            { id: 'ui:Menu/Quit', kind: 'button', action: 'Quit', disabled: true },
        ], { roleMap: GODOT_KINDS, name: 'rows' });
        const group = tree.get('ui:Menu');
        if (!group || group.role !== ROLES.GROUP) throw new Error('the path prefix did not mint a group');
        const start = tree.get('ui:Menu/Start');
        if (!start || start.id !== 'ui:Menu/Start') throw new Error('the handle was rewritten');
        if (start.role !== ROLES.BUTTON) throw new Error('the kind did not map to a role');
        return '2 rows -> ' + tree.size() + ' nodes';
    });

    await acheck('the mcp stdio handler serves a remote door (N33)', async () => {
        const nodes = [{ id: 'ui:start', role: ROLES.BUTTON, name: 'Start', actions: [ACTIONS.ACTIVATE], disabled: false }];
        const client = {
            mapNodes: null,
            canSee: null,
            observe: async () => ({ ok: true, surface: 'door', nodes }),
            act: async (id, verb) => ({ ok: true, id, verb }),
            events: async () => ({ ok: true, frame: 0, events: [] }),
            see: async () => ({ ok: false, reason: 'this surface has no eyes' }),
        };
        const handle = createRemoteHandler(client);
        const init = await handle({ jsonrpc: '2.0', id: 1, method: 'initialize' });
        if (!init.result || init.result.protocolVersion !== '2024-11-05') throw new Error('initialize failed');
        const list = await handle({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
        if (!list.result.tools.some((t) => t._handle === 'ui:start')) throw new Error('the catalog missed the door handle');
        const call = await handle({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'act__ui_3a_start', arguments: {} } });
        if (!call.result || call.result.isError) throw new Error('the act was refused: ' + JSON.stringify(call));
        return 'initialize + list + call';
    });

    check('the core predicate vocabulary resolves and advertises (N34)', () => {
        const b = demoBridge();
        const snap = b.observe();
        if (!Array.isArray(snap.predicates) || !snap.predicates.includes('handle_present')) {
            throw new Error('observe did not advertise the vocabulary');
        }
        if (!evaluatePredicate(snap, { handle_present: 'ui:start' })) throw new Error('handle_present missed');
        if (evaluatePredicate(snap, { value_equals: { handle: 'ui:volume', value: 51 } })) {
            throw new Error('value_equals matched a wrong value');
        }
        if (!evaluatePredicate(snap, { text_contains: 'volume' })) throw new Error('text_contains missed');
        return snap.predicates.length + ' key(s)';
    });

    await acheck('a gated act parks and an approval event resolves the wait (N35)', async () => {
        const { awaitingApproval } = await import('./approval.mjs');
        const b = demoBridge();
        b.on('ui:start', { activate: () => awaitingApproval({ token: 't1', handle: 'ui:start' }) });
        const waiting = b.waitFor({ event: 'approval' }, 1000);
        const refused = b.act('ui:start');
        if (refused.ok) throw new Error('the gated act ran');
        if (b.pending().length !== 1) throw new Error('the act did not park');
        const decided = b.approve('t1', { by: 'check' });
        if (!decided.ok) throw new Error('the approval was refused');
        const ev = await waiting;
        if (!ev.ok) throw new Error('the approval event did not resolve the wait');
        return 'parked then approved';
    });

    await acheck('a bounded data: capture is lawful and an oversized one is refused (N23)', async () => {
        const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
        const ok = new Bridge({ name: 'canvas', see: async () => ({ ok: true, url: png }) });
        const shot = await ok.see();
        if (!shot.ok) throw new Error('a lawful data URL was refused: ' + shot.reason);
        const big = new Bridge({
            name: 'canvas',
            see: async () => ({ ok: true, url: 'data:image/png;base64,' + 'A'.repeat(2 * 1024 * 1024 + 1) }),
        });
        const over = await big.see();
        if (over.ok) throw new Error('an oversized data URL was accepted');
        return 'bounded';
    });

    check('the embedded bundle is deterministic and runs as a classic script (N27)', () => {
        const text = bundleEmbedded();
        if (text !== bundleEmbedded()) throw new Error('two renders differ');
        const ctx = { globalThis: {} };
        vm.createContext(ctx);
        vm.runInContext(text, ctx);
        const api = ctx.globalThis.GamestructEmbedded;
        if (!api || typeof api.createFacade !== 'function') throw new Error('the bundle did not expose createFacade');
        return text.length + ' bytes';
    });

    check('removing a handle takes it out of both lanes and drops its handlers (N9)', () => {
        const b = new Bridge({ name: 'shrink' });
        b.tree.add(null, { id: 'ui:list', role: ROLES.LIST });
        b.tree.add('ui:list', { id: 'ui:list:row', role: ROLES.LISTITEM, name: 'Row', actions: [ACTIONS.ACTIVATE] });
        b.on('ui:list:row', { activate: () => 'row' });
        if (!b.remove('ui:list')) throw new Error('remove refused a live handle');
        if (b.tree.has('ui:list:row')) throw new Error('the subtree survived the remove');
        const res = b.act('ui:list:row');
        if (res.ok) throw new Error('a handler below the removed node still ran');
        if (render(b).focusOrder.length || toolCatalog(b).length) throw new Error('a lane still lists the removed subtree');
        return 'gone from both lanes';
    });

    check('observe() hands back a snapshot, not the live tree (N9)', () => {
        const b = demoBridge();
        const snap = b.observe();
        snap.nodes[0].name = 'CORRUPTED';
        if (b.tree.list()[0].name === 'CORRUPTED') throw new Error('the snapshot aliased the live node');
        snap.meta.injected = true;
        if (b.meta.injected) throw new Error('the snapshot aliased the live meta');
        if (b.observe().nodes[0].name === 'CORRUPTED') throw new Error('the corruption reached a later snapshot');
        return 'copied';
    });

    check('the audit flags a dead control but not a read-only row (N8)', () => {
        const b = new Bridge({ name: 'rows' });
        b.tree.add(null, { id: 'ui:dead', role: ROLES.BUTTON, name: 'Dead', actions: [] });
        b.tree.add(null, { id: 'ui:row', role: ROLES.LISTITEM, name: 'Read only', actions: [] });
        const res = audit(b);
        const ids = res.problems.map((p) => p.id);
        if (!ids.includes('ui:dead')) throw new Error('a dead control passed the audit');
        if (ids.includes('ui:row')) throw new Error('a lawful read-only row was flagged');
        return '1 problem, the control';
    });

    await acheck('the wire refuses an oversized body and an oversized wait (N36)', async () => {
        const handle = httpHandler(demoBridge(), { token: 'secret' });
        const auth = { authorization: 'Bearer secret' };
        const big = await handle({ method: 'POST', url: '/act', headers: auth, body: 'x'.repeat(MAX_BODY + 1) });
        if (big.status !== 413) throw new Error('an oversized body got ' + big.status);
        const wait = await handle({
            method: 'POST',
            url: '/wait_for',
            headers: auth,
            body: { predicate: { handle_present: 'ui:start' }, timeoutMs: 60001 },
        });
        if (wait.status !== 400) throw new Error('an oversized wait got ' + wait.status);
        return '413 + 400';
    });

    check('the ring bounds a wide detail by size and by key count (N37)', () => {
        const b = demoBridge();
        const wide = {};
        for (let i = 0; i < 4000; i += 1) wide['k' + i] = 'v';
        b.ring.push('wide', wide);
        const entry = b.events(-1).events[0];
        const text = JSON.stringify(entry.detail);
        if (text.length > 8192) throw new Error('a wide detail kept ' + text.length + ' chars');
        if (entry.detail._truncated !== true) throw new Error('the detail was not marked truncated');
        if (!(entry.detail._dropped > 0)) throw new Error('the dropped keys were not counted');
        return text.length + ' chars';
    });

    await acheck('a headless surface answers a labeled perception tree (N39)', async () => {
        const b = new Bridge({
            name: 'headless',
            see: async () => ({
                ok: true, mode: 'structure', reason: 'no renderer',
                world: [{ id: 'world:e9', action: 'Wolf' }], ui: [{ id: 'ui:attack', action: 'Attack' }],
            }),
        });
        const shot = await b.see({ label: 'probe' });
        if (!shot.ok || shot.mode !== 'structure') throw new Error('a labeled tree was refused: ' + shot.reason);
        if (shot.mime) throw new Error('a structure answer was stamped as an image');
        if (!b.see || (await b.see()).mode !== 'structure') throw new Error('the eyes vanished on a second call');
        return 'structure, not pixels';
    });

    return { ok: rows.every((r) => r.ok), rows };
}
