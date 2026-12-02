#!/usr/bin/env node
/**
 * gamestruct QC — the DEPLOYED Synmergia world, driven live.
 *
 * The other harnesses prove the library. This one proves the lane against the
 * real thing: it unlocks the early-access gate, boots the wasm client, reads
 * `window.SynmergiaAgent`, folds the live snapshot through the synmergia
 * adapter, and prints what BOTH lanes see. It then attempts one act and
 * reports the answer - an honest refusal is a PASS, because the deployed
 * config is fail-closed until the operator sets `SynmergiaConfig.agent`.
 *
 * The access key is a credential: it is read from `SYN_KEY` and never
 * printed, stored, or committed.
 *
 * Run:
 *   SYN_KEY=<key> GAMESTRUCT_QC_DEPS=/workspace/qc/node_modules \
 *     node labs/qc-live-synmergia.mjs [--url https://synmergia.creadev.org]
 */
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildBridge } from '../lib/adapters/synmergia.mjs';
import { human, agent } from '../lib/index.mjs';

const DEPS = process.env.GAMESTRUCT_QC_DEPS;
const KEY = process.env.SYN_KEY;
if (!DEPS || !KEY) {
    console.error('set GAMESTRUCT_QC_DEPS (a node_modules dir with playwright) and SYN_KEY');
    process.exit(2);
}
const arg = (name, fallback) => {
    const i = process.argv.indexOf('--' + name);
    return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
};
const BASE = arg('url', 'https://synmergia.creadev.org').replace(/\/$/, '');
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { chromium } = createRequire(DEPS + '/')('playwright');

// QC_CHROME points at a system chromium when the bundled one is absent.
const browser = await chromium.launch({ args: ['--no-sandbox'],
    ...(process.env.QC_CHROME ? { executablePath: process.env.QC_CHROME } : {}) });
const ctx = await browser.newContext();
const page = await ctx.newPage();
const bad = [];
page.on('response', (r) => { if (r.status() >= 400) bad.push(r.status() + ' ' + r.url().slice(0, 120)); });

const out = { base: BASE, checks: {} };
try {
    await page.goto(BASE + '/play', { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForSelector('#gate-pass', { timeout: 30000 });
    await page.fill('#gate-pass', KEY);
    await page.click('button:has-text("Unlock")');

    // the game boots inside the play page; poll for the wire instead of guessing
    const game = await (async () => {
        const t0 = Date.now();
        while (Date.now() - t0 < 180000) {
            for (const f of page.frames()) {
                if (!f.url().includes('/game')) continue;
                try {
                    if (await f.evaluate(() => typeof window.SynmergiaAgent === 'object' && window.SynmergiaAgent !== null)) return f;
                } catch (e) { /* the frame is navigating */ }
            }
            await page.waitForTimeout(2000);
        }
        return null;
    })();
    if (!game) throw new Error('the game frame never exposed window.SynmergiaAgent in 180s');

    // the driver installs a few seconds after the menu is up
    let snap = null;
    for (let i = 0; i < 30; i += 1) {
        snap = await game.evaluate(() => JSON.parse(window.SynmergiaAgent.observe()));
        if (snap && snap.scene) break;
        await page.waitForTimeout(1000);
    }

    out.live = { scene: snap.scene, frame: snap.frame, enabled: snap.enabled, in_world: snap.in_world,
        actions: snap.actions.map((a) => ({ id: a.id, action: a.action })) };
    out.wire = await game.evaluate(() => Object.keys(window.SynmergiaAgent));

    const bridge = buildBridge(snap);
    out.tree = { nodes: bridge.tree.size(), ids: bridge.tree.list().map((n) => n.id) };
    out.human = human.a11yDump(bridge).split('\n').filter(Boolean);
    out.agent = agent.toolCatalog(bridge).map((t) => t.name + ' ' + JSON.stringify(t.inputSchema.properties.verb.enum));
    out.audit = human.audit(bridge);

    out.act = snap.actions[0]
        ? await game.evaluate((id) => JSON.parse(window.SynmergiaAgent.act(id, 'activate')), snap.actions[0].id)
        : { ok: false, reason: 'the surface offered no action to try' };
    out.events = await game.evaluate(() => JSON.parse(window.SynmergiaAgent.events(-1)));

    const ids = out.tree.ids;
    out.checks = {
        'the live surface answered observe': Boolean(snap.scene) && snap.ok === true,
        'the adapter mapped the door handles verbatim': snap.actions.every((a) => ids.includes(a.id)),
        'both lanes see the same handles': snap.actions.every((a) => out.agent.some((t) => t.includes(a.id.replace(/[^A-Za-z0-9_]/g, (c) => '_' + c.charCodeAt(0).toString(16) + '_')))),
        'the audit is clean on live data': out.audit.ok === true,
        'events answers': out.events.ok === true,
        'an act is answered, never thrown': out.act && typeof out.act.ok === 'boolean',
    };
} catch (e) {
    out.error = String(e.message || e).split('\n')[0];
} finally {
    await browser.close();
}

const failed = Object.entries(out.checks).filter(([, v]) => !v);
console.log(JSON.stringify(out, null, 2));
if (out.act && out.act.ok === false) console.log('note: act refused honestly -> ' + out.act.reason);
if (bad.length) console.log('4xx during the run (non-fatal probes): ' + [...new Set(bad)].join(', '));
console.log(failed.length || out.error ? 'qc-live-synmergia: FAILED — ' + (out.error || failed.map(([k]) => k).join('; ')) : 'qc-live-synmergia: all checks pass');
process.exit(failed.length || out.error ? 1 : 0);
