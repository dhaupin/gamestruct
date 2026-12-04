#!/usr/bin/env node
/**
 * gamestruct CLI.
 *
 *   gamestruct check     run the self-checks (the bridgeworks' own gates)
 *   gamestruct audit     run the a11y audit against a live door (HTTP) or an
 *                        embedded facade; exit 0 clean, 1 problems, 2 no surface
 *   gamestruct doctor    build a demo surface and dump BOTH lanes' output,
 *                        proving the tree renders to a screen reader AND to
 *                        an MCP client from the one description
 *   gamestruct version   print the version
 *
 * `doctor` is the truth battery: it never claims a surface is accessible --
 * it SHOWS the a11y dump and the tool catalog, and runs the a11y audit.
 *
 * Zero dependencies.
 */

import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { Bridge, ROLES, ACTIONS, VERSION, CORE_PREDICATES, human, agent } from '../lib/index.mjs';
import { createFacade } from '../lib/bindings/embedded.mjs';
import { runAudit, EXIT_UNREACHABLE } from '../lib/audit-runner.mjs';
import { DoorClient } from '../lib/adapters/vant.mjs';
import { runStdio, liveBridge } from '../lib/mcp-stdio.mjs';
import * as tui from '../lib/hosts/tui.mjs';

const VALUE_FLAGS = new Set(['--door', '--token', '--embedded', '--map-nodes', '--wait-for',
    '--timeout', '--name', '--out', '--global', '--allow-duplicate']);
const KNOWN_FLAGS = new Set([...VALUE_FLAGS, '--json', '--check', '--help', '-h']);

/** A value flag followed by nothing (or by another flag) is a usage error:
 *  without this, `--token --name x` silently took "--name" as the token. */
function missingFlagValue(args) {
    for (let i = 0; i < args.length; i++) {
        if (!VALUE_FLAGS.has(args[i])) continue;
        const v = args[i + 1];
        if (v === undefined || KNOWN_FLAGS.has(v)) return args[i];
    }
    return null;
}

/** The door token: a long-lived MCP server would otherwise publish its
 *  credential in `ps` / /proc/<pid>/cmdline for the whole session. */
function doorToken(flag) {
    return flag || process.env.GAMESTRUCT_TOKEN || '';
}

const argv = process.argv.slice(2);
const verb = argv[0] || 'help';

switch (verb) {
    case 'check':
        process.exit(await runCheck());
        break;
    case 'audit':
        process.exit(await runAuditCommand(argv.slice(1)));
        break;
    case 'doctor':
        process.exit(runDoctor());
        break;
    case 'mcp':
        process.exit(await runMcpCommand(argv.slice(1)));
        break;
    case 'bundle-embedded':
        process.exit(await runBundleEmbedded(argv.slice(1)));
        break;
    case 'predicates':
        process.exit(runPredicates(argv.slice(1)));
        break;
    case 'tui':
        process.exit(await runTui(argv.slice(1)));
        break;
    case 'version':
    case '--version':
    case '-v':
        console.log(VERSION);
        process.exit(0);
        break;
    case 'help':
    case '--help':
    case '-h':
    default:
        if (!['help', '--help', '-h'].includes(verb)) {
            console.error('gamestruct: unknown command "' + verb + '" (try: gamestruct help)');
        }
        printHelp();
        process.exit(verb === 'help' || verb === '--help' || verb === '-h' ? 0 : 1);
}

function printHelp() {
    console.log(`gamestruct ${VERSION} — the lane bridge

usage:
  gamestruct check      run the bridgeworks self-checks
  gamestruct audit      audit a live surface (see: gamestruct audit --help)
  gamestruct doctor     build a demo surface, show both lanes + the audit
  gamestruct mcp        serve a running door as MCP on stdio (see: gamestruct mcp --help)
  gamestruct bundle-embedded  derive the browser IIFE of the embedded binding
  gamestruct predicates print the wait_for vocabulary a door evaluates (N34)
  gamestruct tui        the human lane on a terminal (--door <url> for a live one)
  gamestruct version    print the version
  gamestruct help       this text
`);
}

function printAuditHelp() {
    console.error(`gamestruct audit ${VERSION} — the a11y gate over a wire

usage:
  gamestruct audit --door <url> [--token <t>] [--json]
  gamestruct audit --embedded <module> [--json]
  gamestruct audit --door <url> --map-nodes <module> [--json]

options:
  --door <url>            audit a running HTTP door
  --embedded <module>     audit an embedded facade (a module exporting
                          { facade } or { callbacks, read })
  --map-nodes <module>    fold a world door's own snapshot into nodes (a
                          path, or a package specifier)
  --wait-for <json>       settle on a field-match predicate first
  --timeout <ms>          the settle timeout (default 5000)
  --allow-duplicate a,b   allow one exact duplicate pair (repeatable)
  --json                  print a machine-readable report

exit: 0 clean, 1 audit failures, 2 unreachable or no surface
`);
}

function printBundleHelp(log = console.log) {
    log(`gamestruct bundle-embedded ${VERSION} — the browser IIFE of the embedded binding

usage:
  gamestruct bundle-embedded --out <path> [--check] [--global <name>]

options:
  --out <path>       where to write the bundle (required)
  --check            compare, do not write; exit 1 when the file has drifted
  --global <name>    the global the IIFE assigns (default: GamestructEmbedded)

The output is deterministic, so a host's drift guard is a byte compare.
exit: 0 ok / in sync, 1 drift or missing (--check), 2 usage or source error
`);
}

async function runBundleEmbedded(args) {
    const opts = {};
    for (let i = 0; i < args.length; i++) {
        const a = args[i];
        if (a === '--out') {
            opts.out = args[++i];
        } else if (a === '--check') {
            opts.check = true;
        } else if (a === '--global') {
            opts.globalName = args[++i];
        } else if (a === '--help' || a === '-h') {
            printBundleHelp();
            return 0;
        } else {
            console.error('bundle-embedded: unknown argument ' + JSON.stringify(a));
            printBundleHelp(console.error);
            return 2;
        }
    }
    if (!opts.out) {
        console.error('bundle-embedded: pass --out <path>');
        printBundleHelp(console.error);
        return 2;
    }
    const { bundleEmbedded } = await import('../lib/bundle.mjs');
    let text;
    try {
        text = bundleEmbedded({ globalName: opts.globalName });
    } catch (err) {
        console.error('bundle-embedded: ' + err.message);
        return 2;
    }
    if (opts.check) {
        if (!existsSync(opts.out)) {
            console.error('bundle-embedded: FAIL ' + opts.out + ' is missing - run gamestruct bundle-embedded --out ' + opts.out);
            return 1;
        }
        let have;
        try {
            have = readFileSync(opts.out, 'utf8');
        } catch (err) {
            console.error('bundle-embedded: cannot read ' + opts.out + ': ' + err.message);
            return 2;
        }
        if (have !== text) {
            console.error('bundle-embedded: FAIL ' + opts.out + ' has drifted from this gamestruct - regenerate and commit it');
            return 1;
        }
        console.log('bundle-embedded: in sync (' + text.length + ' bytes)');
        return 0;
    }
    try {
        writeFileSync(opts.out, text);
    } catch (err) {
        console.error('bundle-embedded: cannot write ' + opts.out + ': ' + err.message);
        return 2;
    }
    console.log('bundle-embedded: wrote ' + opts.out + ' (' + text.length + ' bytes)');
    return 0;
}

function printMcpHelp(log = console.log) {
    log(`gamestruct mcp ${VERSION} — serve a running door as MCP on stdio

usage:
  gamestruct mcp --door <url> [--map-nodes <module>] [--token <t>] [--name <n>]
                 [--wait-for <json>] [--timeout <ms>]

options:
  --door <url>            the running HTTP door (127.0.0.1 by default in worlds)
  --map-nodes <module>    fold a world door's own snapshot into nodes (a
                          path, or a package specifier)
                          (the adapter's doorNodes; omit for a door serving nodes)
  --token <t>             bearer token for the door (or GAMESTRUCT_TOKEN;
                          prefer the env var: argv is visible in ps)
  --name <n>              the MCP server name (default: gamestruct:door)
  --wait-for <json>       settle on a field-match predicate before serving
  --timeout <ms>          the settle timeout (default 15000)

Messages are newline-delimited JSON-RPC on stdin/stdout; logs go to stderr.
exit: 0 on EOF, 2 when the door is unreachable at startup
`);
}

async function runMcpCommand(args) {
    const missing = missingFlagValue(args);
    if (missing) {
        console.error('mcp: ' + missing + ' needs a value');
        printMcpHelp(console.error);
        return EXIT_UNREACHABLE;
    }
    const opts = { timeoutMs: 15000 };
    let mapNodesPath = null;
    let waitForRaw = null;

    for (let i = 0; i < args.length; i++) {
        const a = args[i];
        if (a === '--door') {
            opts.door = args[++i];
        } else if (a === '--token') {
            opts.token = args[++i];
        } else if (a === '--name') {
            opts.name = args[++i];
        } else if (a === '--map-nodes') {
            mapNodesPath = args[++i];
        } else if (a === '--wait-for') {
            waitForRaw = args[++i];
        } else if (a === '--timeout') {
            opts.timeoutMs = Number(args[++i]);
        } else if (a === '--help' || a === '-h') {
            printMcpHelp();
            return 0;
        } else {
            console.error('mcp: unknown argument ' + JSON.stringify(a));
            printMcpHelp(console.error);
            return EXIT_UNREACHABLE;
        }
    }

    if (!opts.door) {
        console.error('mcp: pass --door <url>');
        printMcpHelp(console.error);
        return EXIT_UNREACHABLE;
    }
    if (waitForRaw !== null) {
        try {
            opts.waitFor = JSON.parse(waitForRaw);
        } catch (err) {
            console.error('mcp: --wait-for must be JSON data: ' + err.message);
            return EXIT_UNREACHABLE;
        }
        if (!opts.waitFor || typeof opts.waitFor !== 'object' || Array.isArray(opts.waitFor)) {
            console.error('mcp: --wait-for must be a JSON object');
            return EXIT_UNREACHABLE;
        }
    }
    if (mapNodesPath) {
        try {
            opts.mapNodes = await loadMapNodes(mapNodesPath);
        } catch (err) {
            console.error('mcp: ' + err.message);
            return EXIT_UNREACHABLE;
        }
    }

    const client = new DoorClient({ url: opts.door, token: doorToken(opts.token), mapNodes: opts.mapNodes });
    // A door that is not up yet is a startup failure, not a stream of errors:
    // the host starts the game, then the bridge. --wait-for settles instead.
    let ready;
    if (opts.waitFor) {
        ready = await client.waitFor(opts.waitFor, opts.timeoutMs);
    } else {
        const snap = await client.observe();
        ready = snap && snap.ok === false ? { ok: false, reason: snap.reason } : { ok: true };
    }
    if (!ready || ready.ok === false) {
        console.error('mcp: door unreachable at startup: ' + ((ready && ready.reason) || 'no answer'));
        return EXIT_UNREACHABLE;
    }
    return runStdio({ client, name: opts.name });
}

async function runAuditCommand(args) {
    const opts = { allowDuplicates: [] };
    let embeddedPath = null;
    let mapNodesPath = null;
    let waitForRaw = null;

    const missing = missingFlagValue(args);
    if (missing) {
        console.error('audit: ' + missing + ' needs a value');
        printAuditHelp(console.error);
        return EXIT_UNREACHABLE;
    }

    for (let i = 0; i < args.length; i++) {
        const a = args[i];
        if (a === '--json') {
            opts.json = true;
        } else if (a === '--door') {
            opts.door = args[++i];
        } else if (a === '--token') {
            opts.token = args[++i];
        } else if (a === '--embedded') {
            embeddedPath = args[++i];
        } else if (a === '--map-nodes') {
            mapNodesPath = args[++i];
        } else if (a === '--wait-for') {
            waitForRaw = args[++i];
        } else if (a === '--timeout') {
            opts.timeoutMs = Number(args[++i]);
        } else if (a === '--allow-duplicate') {
            const pair = String(args[++i] || '').split(',').map((s) => s.trim());
            if (pair.length !== 2 || !pair[0] || !pair[1]) {
                console.error('audit: --allow-duplicate needs "<handleA>,<handleB>"');
                return EXIT_UNREACHABLE;
            }
            opts.allowDuplicates.push(pair);
        } else if (a === '--help' || a === '-h') {
            printAuditHelp();
            return 0;
        } else {
            console.error('audit: unknown argument ' + JSON.stringify(a));
            printAuditHelp();
            return EXIT_UNREACHABLE;
        }
    }

    if (!opts.door && !embeddedPath) {
        console.error('audit: pass --door <url> or --embedded <module>');
        printAuditHelp();
        return EXIT_UNREACHABLE;
    }
    if (waitForRaw !== null) {
        try {
            opts.waitFor = JSON.parse(waitForRaw);
        } catch (err) {
            console.error('audit: --wait-for must be JSON data: ' + err.message);
            return EXIT_UNREACHABLE;
        }
        if (!opts.waitFor || typeof opts.waitFor !== 'object' || Array.isArray(opts.waitFor)) {
            console.error('audit: --wait-for must be a JSON object');
            return EXIT_UNREACHABLE;
        }
    }
    if (embeddedPath) {
        try {
            opts.embedded = await loadFacade(embeddedPath);
        } catch (err) {
            console.error('audit: ' + err.message);
            return EXIT_UNREACHABLE;
        }
    }
    if (mapNodesPath) {
        try {
            opts.mapNodes = await loadMapNodes(mapNodesPath);
        } catch (err) {
            console.error('audit: ' + err.message);
            return EXIT_UNREACHABLE;
        }
    }

    opts.token = doorToken(opts.token);
    const { exitCode, report } = await runAudit(opts);
    if (opts.json) {
        console.log(JSON.stringify(report, null, 2));
    } else if (report.ok) {
        console.log(`PASS  ${report.surface || report.transport || 'surface'}  ${report.nodes} node(s), 0 problem(s)`);
    } else if (report.problems && report.problems.length) {
        for (const p of report.problems) console.log(`FAIL  ${p.id}  ${p.problem}`);
        console.log('');
        console.log(`${report.problems.length} problem(s) on ${report.surface || report.transport || 'surface'}`);
    } else {
        console.error('UNREACHABLE  ' + (report.reason || 'no surface'));
    }
    return exitCode;
}

/**
 * A `--map-nodes` / `--embedded` value is a PATH first and a PACKAGE SPECIFIER
 * second. `gamestruct/adapters/synmergia` is the module a host usually means,
 * and forcing it to write a one-line hop file (or a node_modules path) made
 * the documented adapter unreachable from the documented flag.
 */
async function importModule(spec) {
    const isPath = spec.startsWith('.') || spec.startsWith('/') || spec.startsWith('file:') || existsSync(spec);
    return import(isPath ? pathToFileURL(resolve(spec)).href : spec);
}

async function loadFacade(path) {
    const mod = await importModule(path);
    let facade = mod.facade || mod.default;
    if (typeof facade === 'function' && typeof facade.observe !== 'function') facade = await facade();
    if (!facade || typeof facade.observe !== 'function') {
        if (mod.callbacks && typeof mod.read === 'function') {
            facade = createFacade({ callbacks: mod.callbacks, read: mod.read, clear: mod.clear, parse: mod.parse });
        }
    }
    if (!facade || typeof facade.observe !== 'function') {
        throw new Error('--embedded module must export a facade (or { callbacks, read })');
    }
    return facade;
}

async function loadMapNodes(path) {
    const mod = await importModule(path);
    const fn = mod.doorNodes || mod.mapNodes || mod.default;
    if (typeof fn !== 'function') throw new Error('--map-nodes module must export a function');
    return fn;
}

// The terminal host: the human lane on a device without a pointer. Renders
// the SAME tree the agent lane reads and drives it with keys. Interactive on
// a TTY; on a pipe it prints one frame and exits (so CI can read it).
/** The shared `wait_for` vocabulary (N34). A door may also match any shallow
 *  top-level snapshot field, which no static list can know: say so. */
function runPredicates(args) {
    const json = args.includes('--json');
    const extra = ['(any shallow top-level snapshot field, e.g. in_world)'];
    if (json) {
        console.log(JSON.stringify({ predicates: CORE_PREDICATES, extra: ['any shallow snapshot field'] }, null, 2));
        return 0;
    }
    console.log('the wait_for vocabulary (SPEC N34) — every conforming door evaluates:');
    for (const key of CORE_PREDICATES) console.log('  ' + key);
    console.log('plus:');
    for (const line of extra) console.log('  ' + line);
    console.log('\nobserve() advertises the exact set a door supports (N29).');
    return 0;
}

function printTuiHelp(log = console.log) {
    log(`gamestruct tui ${VERSION} — the human lane on a device without a pointer

usage:
  gamestruct tui                                   the demo surface
  gamestruct tui --door <url> [--token <t>]        a RUNNING door
               [--map-nodes <path|package>] [--wait-for <json>] [--timeout <ms>]

The terminal host renders the SAME tree the agent lane reads and drives it
with keys (tab/enter/typing). With --door it renders the door's current
surface instead of the demo, so a blind user on a text console drives the
real world: a local bridge and a remote one are one lane, never two.

options:
  --door <url>            the running HTTP door
  --map-nodes <module>    fold a world door's own snapshot into nodes (a
                          path, or a package specifier)
  --token <t>             the door's bearer token (or GAMESTRUCT_TOKEN)
  --wait-for <json>       settle on a field-match predicate first
  --timeout <ms>          the settle timeout (default 5000)
  --name <n>              the surface name in the frame header

keys: tab/shift+tab move, enter/space act, typing sets a value, r re-reads a
door, q quits. On a pipe it prints one frame and exits (so CI can read it).

exit: 0 rendered (or quit), 2 unreachable or no surface
`);
}

async function runTui(args = []) {
    let doorUrl = null;
    let mapNodesPath = null;
    let token = null;
    let waitForRaw = null;
    let timeoutMs = null;
    let name = null;

    const missing = missingFlagValue(args);
    if (missing) {
        console.error('tui: ' + missing + ' needs a value');
        printTuiHelp(console.error);
        return 2;
    }
    for (let i = 0; i < args.length; i++) {
        const a = args[i];
        if (a === '--door') doorUrl = args[++i];
        else if (a === '--map-nodes') mapNodesPath = args[++i];
        else if (a === '--token') token = args[++i];
        else if (a === '--wait-for') waitForRaw = args[++i];
        else if (a === '--timeout') timeoutMs = Number(args[++i]);
        else if (a === '--name') name = args[++i];
        else if (a === '--help' || a === '-h') { printTuiHelp(); return 0; }
        else {
            console.error('tui: unknown argument ' + JSON.stringify(a));
            printTuiHelp(console.error);
            return 2;
        }
    }

    const piped = !process.stdout.isTTY;
    const width = process.stdout.columns || 72;

    if (!doorUrl) {
        const bridge = new Bridge({ name: name || 'demo' });
        bridge.tree.add(null, { id: 'ui:start', role: ROLES.BUTTON, name: 'Start game' });
        bridge.tree.add(null, { id: 'ui:volume', role: ROLES.SLIDER, name: 'Volume', value: 50, min: 0, max: 100 });
        bridge.tree.add(null, { id: 'ui:mute', role: ROLES.CHECKBOX, name: 'Mute', checked: false });
        bridge.tree.add(null, { id: 'ui:status', role: ROLES.STATUS, name: 'Ready' });
        bridge.on('ui:start', { activate: () => 'starting' });
        bridge.on('ui:volume', { set_value: (v) => v });
        bridge.on('ui:mute', { activate: () => true });
        if (piped) {
            const first = tui.focusOrder(bridge)[0];
            if (first) bridge.focus(first);
            process.stdout.write(tui.render(bridge, { width }) + '\n');
            return 0;
        }
        await tui.run(bridge, { width });
        return 0;
    }

    let waitFor = null;
    if (waitForRaw !== null) {
        try {
            waitFor = JSON.parse(waitForRaw);
        } catch (err) {
            console.error('tui: --wait-for must be JSON data: ' + err.message);
            return 2;
        }
        if (!waitFor || typeof waitFor !== 'object' || Array.isArray(waitFor)) {
            console.error('tui: --wait-for must be a JSON object');
            return 2;
        }
    }
    let mapNodes = null;
    if (mapNodesPath) {
        try {
            mapNodes = await loadMapNodes(mapNodesPath);
        } catch (err) {
            console.error('tui: ' + err.message);
            return 2;
        }
    }

    const client = new DoorClient({ url: doorUrl, token: doorToken(token), mapNodes });
    if (waitFor) {
        const settled = await client.waitFor(waitFor, timeoutMs || 5000);
        if (!settled || settled.ok !== true) {
            console.error('UNREACHABLE  the surface did not settle: ' + ((settled && settled.reason) || 'wait_for failed'));
            return 2;
        }
    }
    const build = () => liveBridge(client, { name: name || undefined });
    const first = await build();
    if (!first.ok) {
        console.error('UNREACHABLE  ' + first.reason);
        return 2;
    }
    if (piped) {
        const focus = tui.focusOrder(first.bridge)[0];
        if (focus) first.bridge.focus(focus);
        process.stdout.write(tui.render(first.bridge, { width }) + '\n');
        return 0;
    }
    await tui.run(first.bridge, {
        width,
        refresh: async () => {
            const next = await build();
            if (!next.ok) return null;
            return next.bridge;
        },
    });
    return 0;
}

async function runCheck() {
    const { runSelfChecks } = await import('../lib/selfcheck.mjs');
    const res = await runSelfChecks();
    for (const row of res.rows) {
        console.log((row.ok ? '  PASS  ' : '  FAIL  ') + row.name + (row.detail ? '  ' + row.detail : ''));
    }
    console.log('');
    console.log(res.ok ? `OK — ${res.rows.length} checks` : `FAILED — ${res.rows.filter((r) => !r.ok).length} of ${res.rows.length}`);
    return res.ok ? 0 : 1;
}

function runDoctor() {
    const bridge = new Bridge({ name: 'demo' });
    bridge.tree.add(null, { id: 'ui:start', role: ROLES.BUTTON, name: 'Start game' });
    bridge.tree.add(null, { id: 'ui:volume', role: ROLES.SLIDER, name: 'Volume', value: 50, min: 0, max: 100 });
    bridge.tree.add(null, { id: 'ui:mute', role: ROLES.CHECKBOX, name: 'Mute', checked: false });
    bridge.tree.add(null, { id: 'ui:status', role: ROLES.STATUS, name: 'Ready' });
    bridge.on('ui:start', { activate: () => 'starting' });
    bridge.on('ui:volume', { set_value: (v) => v });
    bridge.on('ui:mute', { activate: () => true });

    console.log('=== HUMAN LANE (what a screen reader reads) ===');
    console.log(human.a11yDump(bridge));
    console.log('');
    console.log('focus order:', human.render(bridge).focusOrder.join(' -> '));
    console.log('');
    console.log('=== AGENT LANE (what an MCP client auto-wires) ===');
    for (const tool of agent.toolCatalog(bridge)) {
        console.log('  ' + tool.name + '  — ' + tool.description);
    }
    console.log('');
    const audit = human.audit(bridge);
    console.log('a11y audit:', audit.ok ? 'clean' : JSON.stringify(audit.problems));
    console.log('');
    console.log('=== ONE ACT, EITHER LANE ===');
    console.log('act ui:start ->', JSON.stringify(bridge.act('ui:start')));
    console.log('act ui:volume set_value 75 ->', JSON.stringify(bridge.act('ui:volume', ACTIONS.SET_VALUE, 75)));
    console.log('events since -1 ->', JSON.stringify(bridge.events(-1).events.length) + ' events');
    return audit.ok ? 0 : 1;
}
