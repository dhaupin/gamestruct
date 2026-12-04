/**
 * gamestruct — the audit runner test (issue #54).
 *
 * The runner is the human lane's gate over a wire: the SAME `human.audit`
 * law, three transports, and an exit code that never mistakes a dead
 * connection for a passing audit. These tests drive the published CLI, not a
 * copy of it.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

import { Bridge, ROLES } from '../lib/index.mjs';
import { createHandler } from '../lib/bindings/http.mjs';
import { createDoor, createFacade } from '../lib/bindings/embedded.mjs';
import { runAudit, EXIT_CLEAN, EXIT_FAIL, EXIT_UNREACHABLE } from '../lib/audit-runner.mjs';

const execFileAsync = promisify(execFile);
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BIN = join(REPO_ROOT, 'bin', 'gamestruct.mjs');

function cleanBridge() {
    const b = new Bridge({ name: 'clean' });
    b.tree.add(null, { id: 'ui:start', role: ROLES.BUTTON, name: 'Start game' });
    b.on('ui:start', { activate: () => true });
    return b;
}

function hudBridge() {
    const b = new Bridge({ name: 'hud' });
    b.tree.add(null, { id: 'ui:say_a', role: ROLES.BUTTON, name: 'Say' });
    b.tree.add(null, { id: 'ui:say_b', role: ROLES.BUTTON, name: 'Say' });
    b.tree.add(null, { id: 'ui:glyph', role: ROLES.BUTTON, name: 'P' });
    for (const id of ['ui:say_a', 'ui:say_b', 'ui:glyph']) b.on(id, { activate: () => true });
    return b;
}

function dupBridge() {
    const b = new Bridge({ name: 'dup' });
    b.tree.add(null, { id: 'ui:say_a', role: ROLES.BUTTON, name: 'Say' });
    b.tree.add(null, { id: 'ui:say_b', role: ROLES.BUTTON, name: 'Say' });
    b.on('ui:say_a', { activate: () => true });
    b.on('ui:say_b', { activate: () => true });
    return b;
}

async function serve(handler) {
    const server = createServer(async (req, res) => {
        let raw = '';
        for await (const chunk of req) raw += chunk;
        const parsed = await handler({ method: req.method, url: req.url, body: raw ? JSON.parse(raw) : undefined, headers: req.headers });
        res.writeHead(parsed.status, { 'content-type': 'application/json' });
        res.end(JSON.stringify(parsed.body));
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    return { server, url: 'http://127.0.0.1:' + server.address().port };
}

async function runCli(args, env = {}) {
    try {
        const { stdout, stderr } = await execFileAsync(process.execPath, [BIN, 'audit', ...args],
            { timeout: 20000, env: { ...process.env, ...env } });
        return { code: 0, stdout, stderr };
    } catch (err) {
        return { code: err.code, stdout: err.stdout || '', stderr: err.stderr || '' };
    }
}

test('audit runner: the in-process law returns 1 and names the handle and partner (N31)', async () => {
    const { exitCode, report } = await runAudit({ bridge: hudBridge() });
    assert.equal(exitCode, EXIT_FAIL);
    assert.equal(report.ok, false);
    assert.equal(report.transport, 'in-process');
    const dup = report.problems.find((p) => p.id === 'ui:say_a');
    assert.match(dup.problem, /duplicate/);
    assert.match(dup.problem, /ui:say_b/);
    assert.ok(report.problems.some((p) => p.id === 'ui:glyph' && /glyph/.test(p.problem)));
});

test('audit runner: a clean in-process bridge returns 0', async () => {
    const { exitCode, report } = await runAudit({ bridge: cleanBridge() });
    assert.equal(exitCode, EXIT_CLEAN);
    assert.equal(report.ok, true);
    assert.equal(report.problems.length, 0);
});

test('audit CLI: a clean HTTP door exits 0 and prints PASS', async () => {
    const { server, url } = await serve(createHandler(cleanBridge()));
    try {
        const r = await runCli(['--door', url]);
        assert.equal(r.code, 0, r.stderr);
        assert.match(r.stdout, /^PASS\s+clean\s+2 node\(s\), 0 problem\(s\)/);
    } finally {
        await new Promise((r) => server.close(r));
    }
});

test('audit CLI: a defective HTTP door exits 1, and --json names both handles', async () => {
    const { server, url } = await serve(createHandler(hudBridge()));
    try {
        const r = await runCli(['--door', url, '--json']);
        assert.equal(r.code, 1, r.stderr);
        const report = JSON.parse(r.stdout);
        assert.equal(report.ok, false);
        assert.equal(report.transport, 'http');
        assert.equal(report.surface, 'hud');
        assert.ok(report.problems.some((p) => p.id === 'ui:say_a' && /ui:say_b/.test(p.problem)));
        assert.ok(report.problems.some((p) => p.id === 'ui:say_b' && /ui:say_a/.test(p.problem)));
        assert.ok(report.problems.some((p) => p.id === 'ui:glyph' && /glyph/.test(p.problem)));
    } finally {
        await new Promise((r) => server.close(r));
    }
});

test('audit CLI: a token-protected door is audited with --token, and refused without it', async () => {
    const { server, url } = await serve(createHandler(cleanBridge(), { token: 'sekret' }));
    try {
        const blind = await runCli(['--door', url]);
        assert.equal(blind.code, 2, 'a door that answers 401 is unreachable, not clean: ' + blind.stdout);

        const named = await runCli(['--door', url, '--token', 'sekret']);
        assert.equal(named.code, 0, named.stderr);
        assert.match(named.stdout, /^PASS/);

        const env = await runCli(['--door', url], { GAMESTRUCT_TOKEN: 'sekret' });
        assert.equal(env.code, 0, 'GAMESTRUCT_TOKEN is honoured: ' + env.stderr);
        assert.match(env.stdout, /^PASS/);
    } finally {
        await new Promise((r) => server.close(r));
    }
});

test('audit CLI: a value flag with no value is a usage error, not a silent empty', async () => {
    const r = await runCli(['--door', 'http://127.0.0.1:1', '--token']);
    assert.equal(r.code, 2);
    assert.match(r.stderr, /--token needs a value/);
});

test('audit CLI: an unreachable door exits 2, never 0 or 1', async () => {
    const { server, url } = await serve(createHandler(cleanBridge()));
    await new Promise((r) => server.close(r));
    const r = await runCli(['--door', url, '--json']);
    assert.equal(r.code, 2, 'a dead connection is EXIT_UNREACHABLE: ' + r.stderr);
    const report = JSON.parse(r.stdout);
    assert.equal(report.ok, false);
    assert.ok(report.reason, 'the report says why');
});

test('audit CLI: an embedded facade is audited without a browser', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'gamestruct-audit-'));
    try {
        const embeddedUrl = pathToFileURL(join(REPO_ROOT, 'lib', 'bindings', 'embedded.mjs')).href;
        const indexUrl = pathToFileURL(join(REPO_ROOT, 'lib', 'index.mjs')).href;
        const mod = join(dir, 'facade.mjs');
        writeFileSync(mod, `
import { createDoor, createFacade } from '${embeddedUrl}';
import { Bridge, ROLES } from '${indexUrl}';
const bridge = new Bridge({ name: 'embedded-hud' });
bridge.tree.add(null, { id: 'ui:say_a', role: ROLES.BUTTON, name: 'Say' });
bridge.tree.add(null, { id: 'ui:say_b', role: ROLES.BUTTON, name: 'Say' });
bridge.on('ui:say_a', { activate: () => true });
bridge.on('ui:say_b', { activate: () => true });
const door = createDoor(bridge);
let published = null;
export const facade = createFacade({
    callbacks: {
        observe: () => { published = door.observe(); },
        act: (json) => { published = door.act(json); },
        events: (json) => { published = door.events(json); },
    },
    read: () => published,
});
`);
        const r = await runCli(['--embedded', mod, '--json']);
        assert.equal(r.code, 1, r.stderr);
        const report = JSON.parse(r.stdout);
        assert.equal(report.transport, 'embedded');
        assert.equal(report.surface, 'embedded-hud');
        assert.ok(report.problems.some((p) => p.id === 'ui:say_a' && /ui:say_b/.test(p.problem)));
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('audit CLI: --wait-for settles the surface, and bad predicate data exits 2', async () => {
    const { server, url } = await serve(createHandler(cleanBridge()));
    try {
        const ok = await runCli(['--door', url, '--wait-for', '{"surface":"clean"}']);
        assert.equal(ok.code, 0, ok.stderr);
        const bad = await runCli(['--door', url, '--wait-for', 'not json']);
        assert.equal(bad.code, EXIT_UNREACHABLE);
        assert.match(bad.stderr, /--wait-for must be JSON data/);
        const fn = await runCli(['--door', url, '--wait-for', '{"surface":function(){}}']);
        assert.equal(fn.code, EXIT_UNREACHABLE, 'a function cannot cross as JSON');
    } finally {
        await new Promise((r) => server.close(r));
    }
});

test('audit CLI: --allow-duplicate clears exactly the declared pair', async () => {
    const { server, url } = await serve(createHandler(dupBridge()));
    try {
        const denied = await runCli(['--door', url]);
        assert.equal(denied.code, EXIT_FAIL);
        const allowed = await runCli(['--door', url, '--allow-duplicate', 'ui:say_a,ui:say_b']);
        assert.equal(allowed.code, EXIT_CLEAN, allowed.stderr);
    } finally {
        await new Promise((r) => server.close(r));
    }
});

test('audit CLI: --map-nodes folds a world door that serves no nodes', async () => {
    const server = createServer((req, res) => {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ ok: true, surface: 'world', player: { name: 'Ada' } }));
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const dir = mkdtempSync(join(tmpdir(), 'gamestruct-map-'));
    try {
        const mod = join(dir, 'map.mjs');
        writeFileSync(mod, "export const doorNodes = (snap) => [{ id: 'world:player', role: 'status', name: snap.player.name }];\n");
        const r = await runCli(['--door', 'http://127.0.0.1:' + server.address().port, '--map-nodes', mod, '--json']);
        assert.equal(r.code, 0, r.stderr);
        const report = JSON.parse(r.stdout);
        assert.equal(report.surface, 'world');
        assert.equal(report.nodes, 1);
    } finally {
        rmSync(dir, { recursive: true, force: true });
        await new Promise((r) => server.close(r));
    }
});

test('audit CLI: --map-nodes takes a PACKAGE SPECIFIER, not only a path', async () => {
    // The documented adapter is a subpath export. Making a host write a hop
    // file (or a node_modules path) to reach it was a papercut with a real
    // cost: the flag and the docs named different things.
    const server = createServer((req, res) => {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({
            ok: true,
            scene: 'Login',
            in_world: false,
            actions: [
                { id: 'ui:Login/Buttons/LoginButton', kind: 'button', action: 'Log in', disabled: false },
                { id: 'ui:Login/Form/UsernameField', kind: 'lineedit', action: 'Username', disabled: false, value: '' },
            ],
        }));
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    try {
        const r = await runCli(['--door', 'http://127.0.0.1:' + server.address().port,
            '--map-nodes', 'gamestruct/adapters/synmergia', '--json']);
        assert.equal(r.code, 0, r.stderr + r.stdout);
        const report = JSON.parse(r.stdout);
        assert.ok(report.nodes >= 2, 'the adapter folded the world snapshot: ' + JSON.stringify(report));
    } finally {
        await new Promise((r) => server.close(r));
    }
});

test('audit CLI: a door that serves ROWS is folded, no mapNodes needed (N32)', async () => {
    // Since v1.5 a door may describe its whole surface as rows, and that is
    // the only description that carries the static labels and live regions.
    // The audit refused it ("observe served no nodes"), so the better surface
    // could not be audited at all.
    const server = createServer((req, res) => {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({
            ok: true,
            surface: 'hud',
            rows: [
                { id: 'ui:HUD/Start', kind: 'button', role: 'button', name: 'Start game', actions: ['activate'] },
                { id: 'ui:HUD/Status', kind: 'label', role: 'status', name: 'You are dead', live: true },
            ],
        }));
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    try {
        const r = await runCli(['--door', 'http://127.0.0.1:' + server.address().port, '--json']);
        assert.equal(r.code, 0, r.stderr + r.stdout);
        const report = JSON.parse(r.stdout);
        assert.equal(report.surface, 'hud');
        assert.ok(report.nodes >= 3, 'rows folded into nodes: ' + JSON.stringify(report));
    } finally {
        await new Promise((r) => server.close(r));
    }
});

test('audit CLI: a rows door with a glyph is still failed by name', async () => {
    const server = createServer((req, res) => {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({
            ok: true,
            surface: 'hud',
            rows: [{ id: 'ui:HUD/Pause', kind: 'button', role: 'button', name: 'P', actions: ['activate'] }],
        }));
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    try {
        const r = await runCli(['--door', 'http://127.0.0.1:' + server.address().port, '--json']);
        assert.equal(r.code, 1, r.stderr + r.stdout);
        const report = JSON.parse(r.stdout);
        assert.ok(report.problems.some((p) => p.id === 'ui:HUD/Pause' && /glyph/.test(p.problem)), JSON.stringify(report));
    } finally {
        await new Promise((r) => server.close(r));
    }
});
