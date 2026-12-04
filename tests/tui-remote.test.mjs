/**
 * gamestruct — the terminal host over a DOOR.
 *
 * The TUI is the human lane on a device without a pointer. It used to render
 * only the built-in demo, so a blind user on a text console could drive a
 * toy and nothing else. These tests drive the published CLI against a live
 * stub door: the frame must be the DOOR's surface (nodes or rows, folded the
 * same way every other client folds it), an unreachable door must be a named
 * exit code, and a keypress over the wire must await the door's answer.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { EventEmitter } from 'node:events';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { Bridge, ROLES } from '../lib/index.mjs';
import { DoorClient } from '../lib/adapters/vant.mjs';
import { liveBridge } from '../lib/mcp-stdio.mjs';
import * as tui from '../lib/hosts/tui.mjs';

const execFileAsync = promisify(execFile);
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BIN = join(REPO_ROOT, 'bin', 'gamestruct.mjs');

const ROWS = [
    { id: 'ui:HUD/Start', kind: 'button', role: 'button', name: 'Start game', actions: ['activate'] },
    { id: 'ui:HUD/Status', kind: 'label', role: 'status', name: 'You are dead', live: true },
];

async function serve(observe, opts = {}) {
    const acts = [];
    const server = createServer(async (req, res) => {
        let raw = '';
        for await (const chunk of req) raw += chunk;
        res.writeHead(200, { 'content-type': 'application/json' });
        if (req.url.startsWith('/observe')) return res.end(JSON.stringify(observe));
        const body = raw ? JSON.parse(raw) : {};
        acts.push({ url: req.url, body });
        res.end(JSON.stringify({ ok: true, id: body.id, verb: body.verb, detail: opts.detail }));
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    return { url: 'http://127.0.0.1:' + server.address().port, acts, close: () => new Promise((r) => server.close(r)) };
}

async function runCli(args) {
    try {
        const { stdout, stderr } = await execFileAsync(process.execPath, [BIN, 'tui', ...args], { timeout: 20000 });
        return { code: 0, stdout, stderr };
    } catch (err) {
        return { code: err.code, stdout: err.stdout || '', stderr: err.stderr || '' };
    }
}

test('tui --door renders a ROWS door (the human lane over a wire)', async () => {
    const door = await serve({ ok: true, surface: 'synmergia', canSee: false, rows: ROWS });
    try {
        const r = await runCli(['--door', door.url]);
        assert.equal(r.code, 0, r.stderr);
        assert.match(r.stdout, /button "Start game"/);
        assert.match(r.stdout, /status "You are dead"/);
        assert.match(r.stdout, /\| synmergia\s+\|/, 'the door names the frame');
        assert.doesNotMatch(r.stdout, /Volume/, 'the demo surface must not leak into a door frame');
    } finally {
        await door.close();
    }
});

test('tui --door renders a NODES door (the explicit contract)', async () => {
    const nodes = [
        { id: 'root', role: 'region', name: 'hud', parent: null },
        { id: 'ui:attack', role: 'button', name: 'Attack', parent: 'root', actions: ['activate'] },
    ];
    const door = await serve({ ok: true, surface: 'hud', nodes });
    try {
        const r = await runCli(['--door', door.url]);
        assert.equal(r.code, 0, r.stderr);
        assert.match(r.stdout, /button "Attack"/);
    } finally {
        await door.close();
    }
});

test('tui --door folds a world door through --map-nodes (a package specifier)', async () => {
    const door = await serve({
        ok: true, scene: 'Login', in_world: false,
        actions: [{ id: 'ui:Login/Go', kind: 'button', action: 'Log in', disabled: false }],
    });
    try {
        const r = await runCli(['--door', door.url, '--map-nodes', 'gamestruct/adapters/synmergia']);
        assert.equal(r.code, 0, r.stderr);
        assert.match(r.stdout, /button "Log in"/);
    } finally {
        await door.close();
    }
});

test('tui --door at an unreachable door is exit 2 with a named reason', async () => {
    const r = await runCli(['--door', 'http://127.0.0.1:9']);
    assert.equal(r.code, 2);
    assert.match(r.stderr, /UNREACHABLE/);
});

test('tui --door refuses a surface that describes nothing', async () => {
    const door = await serve({ ok: true, scene: 'Login' });
    try {
        const r = await runCli(['--door', door.url]);
        assert.equal(r.code, 2);
        assert.match(r.stderr, /no nodes and no rows/);
    } finally {
        await door.close();
    }
});

test('a keypress over the wire awaits the door, and reports the door answer', async () => {
    const door = await serve({ ok: true, surface: 'hud', canSee: false, rows: ROWS }, { detail: 'started' });
    try {
        const client = new DoorClient({ url: door.url });
        const built = await liveBridge(client);
        assert.equal(built.ok, true);
        const first = tui.focusOrder(built.bridge)[0];
        assert.equal(first, 'ui:HUD/Start');
        const res = await tui.key(built.bridge, 'enter');
        assert.deepEqual(res, { ok: true, action: 'activate', id: 'ui:HUD/Start', reason: undefined });
        assert.equal(door.acts.length, 1, 'the act crossed the wire');
        assert.deepEqual(door.acts[0].body, { id: 'ui:HUD/Start', verb: 'activate' });
    } finally {
        await door.close();
    }
});

test('a local bridge still answers a key synchronously', () => {
    // The wire path returns a promise; the local path must not, or every
    // existing caller (and the demo) would need an await it never had.
    const b = new Bridge({ name: 'local' });
    b.tree.add(null, { id: 'ui:start', role: ROLES.BUTTON, name: 'Start game' });
    b.on('ui:start', { activate: () => 'ok' });
    const res = tui.key(b, 'enter');
    assert.equal(typeof res.then, 'undefined', 'a local act answers now');
    assert.deepEqual(res, { ok: true, action: 'activate', id: 'ui:start', reason: undefined });
});

test('run(refresh) re-reads the door on r and after an act, keeping focus', async () => {
    const seen = [];
    let frame = 0;
    const build = () => {
        const b = new Bridge({ name: 'remote' });
        b.tree.add(null, { id: 'ui:HUD/Start', role: ROLES.BUTTON, name: 'Start game ' + frame });
        b.on('ui:HUD/Start', { activate: () => 'ok' });
        return b;
    };
    const stdin = new EventEmitter();
    stdin.isTTY = true;
    stdin.setRawMode = () => {};
    stdin.resume = () => {};
    stdin.pause = () => {};
    const chunks = [];
    const stdout = { columns: 72, write: (s) => chunks.push(s) };
    const refresh = async () => {
        seen.push('refresh');
        frame += 1;
        return build();
    };
    const done = tui.run(build(), { stdin, stdout, refresh });
    // one frame painted, then `r` re-reads, then enter acts and re-reads again
    stdin.emit('data', Buffer.from('r'));
    await new Promise((r) => setTimeout(r, 20));
    stdin.emit('data', Buffer.from('\r'));
    await new Promise((r) => setTimeout(r, 20));
    stdin.emit('data', Buffer.from('q'));
    assert.equal(await done, 'quit');
    assert.deepEqual(seen, ['refresh', 'refresh']);
    const painted = chunks.join('');
    assert.match(painted, /Start game 1/, 'the first re-read reached the frame');
    assert.match(painted, /Start game 2/, 'the act re-read reached the frame');
    assert.match(painted, /r re-reads the door/);
});
