#!/usr/bin/env node
/**
 * gamestruct QC — the embedded binding inside a REAL Godot web export.
 *
 * The suite proves the embedded boundary against a fake bridge. This harness
 * proves it against Godot's actual `JavaScriptBridge`: a wasm export in a real
 * Chromium, the shipped IIFE facade on the page, and JSON text crossing in
 * both directions.
 *
 * Needs, outside the repo (so `npm test` stays dependency-free):
 *   1. Godot 4.4.x + its export templates
 *   2. `playwright` with chromium, installed where this script can resolve it
 *   3. an export of labs/godot-probe (see labs/godot-probe/README.md)
 *
 * Run:
 *   GODOT_OUT=/path/to/export GAMESTRUCT_QC_DEPS=/workspace/qc/node_modules \
 *     node labs/qc-godot.mjs
 */
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const DEPS = process.env.GAMESTRUCT_QC_DEPS;
if (!DEPS) {
    console.error('set GAMESTRUCT_QC_DEPS to a node_modules dir holding playwright');
    process.exit(2);
}
const OUT = process.env.GODOT_OUT;
if (!OUT) {
    console.error('qc-godot: set GODOT_OUT to the directory Godot exported index.html into');
    process.exit(2);
}

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { chromium } = createRequire(DEPS + '/')('playwright');

const tmp = mkdtempSync(join(tmpdir(), 'gs-godot-'));
const iife = join(tmp, 'embedded.iife.js');
execFileSync(process.execPath, [join(ROOT, 'bin', 'gamestruct.mjs'), 'bundle-embedded', '--out', iife], { stdio: 'ignore' });

const port = 8123;
const server = spawn('python3', ['-m', 'http.server', String(port), '--bind', '127.0.0.1'], { cwd: OUT, stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 1200));

const browser = await chromium.launch();
const page = await browser.newPage();
const out = { checks: {} };
try {
    await page.goto('http://127.0.0.1:' + port + '/index.html', { waitUntil: 'load', timeout: 60000 });
    await page.waitForFunction(() => typeof window.gsObserve === 'function', null, { timeout: 90000 });
    await page.addScriptTag({ path: iife });

    const r = await page.evaluate(async () => {
        const facade = window.GamestructEmbedded.createFacade({
            callbacks: {
                observe: () => window.gsObserve(),
                act: (t) => window.gsAct(t),
                events: (t) => window.gsEvents(t),
                see: (t) => window.gsSee(t),
            },
            read: () => window.__gsOut,
            clear: () => { window.__gsOut = undefined; },
        });
        const snap = facade.observe();
        const a1 = facade.act('world:fire', 'activate');
        const a2 = facade.act('world:fire', 'activate');
        const set = facade.act('world:name', 'set_value', 'Grace');
        const bad = facade.act('world:nope', 'activate');
        const ev = facade.events(-1);
        const see = await facade.see({ label: 'probe' });
        const wait = await facade.waitFor({ handle_present: 'world:fire' }, 1000);
        const realObserve = window.gsObserve;
        window.gsObserve = () => {};
        const stale = facade.observe();
        window.gsObserve = realObserve;
        const fresh = facade.observe();
        return {
            canSee: facade.canSee,
            nodes: snap.ok ? snap.nodes.map((n) => n.name) : [],
            surface: snap.surface,
            predicates: snap.predicates,
            a1, a2, set, bad, ev, see,
            wait: wait.ok,
            stale,
            fresh: { ok: fresh.ok, nodes: fresh.ok ? fresh.nodes.length : -1 },
        };
    });

    out.checks = {
        'observe crossed the real JavaScriptBridge': r.nodes.length === 4 && r.surface === 'godot',
        'the names arrived intact': JSON.stringify(r.nodes) === JSON.stringify(['Probe', 'Fire', 'Health', 'Name']),
        'the predicate vocabulary travelled': Array.isArray(r.predicates) && r.predicates.includes('handle_absent'),
        'act reached GDScript (counter 1 then 2)': r.a1.ok && r.a1.count === 1 && r.a2.count === 2,
        'a value crossed into GDScript': r.set.ok && r.set.detail === 'Grace',
        'an unknown handle is refused, not thrown': r.bad.ok === false && /no such handle/.test(r.bad.reason),
        'events answered': r.ev.ok === true,
        'a blind host refuses see() honestly': r.see.ok === false && /no eyes/.test(r.see.reason),
        'wait_for polls the real host': r.wait === true,
        'a silent host is refused, not answered with the last result': r.stale.ok === false && /published no/.test(r.stale.reason),
        'the next real poll still works': r.fresh.ok === true && r.fresh.nodes === 4,
    };
} catch (e) {
    out.error = String(e.message || e).split('\n')[0];
} finally {
    await browser.close();
    server.kill();
    rmSync(tmp, { recursive: true, force: true });
}

const bad = Object.entries(out.checks).filter(([, v]) => !v);
console.log(JSON.stringify(out, null, 2));
console.log(bad.length ? 'qc-godot: FAILED — ' + bad.map(([k]) => k).join('; ') : 'qc-godot: all checks pass');
process.exit(bad.length || out.error ? 1 : 0);
