/**
 * gamestruct — the eyes adapter test (issue #52).
 *
 * The adapter's whole job is to delegate a capture and normalize the result
 * to the SPEC N22-N24 descriptor. `spot` and `captureSession` are the
 * adapter's injected collaborators (eyestruct is not a dependency, by house
 * rule 1), so these tests supply the exact eyestruct `spot --json` receipt
 * shape and a real 1x1 PNG for the session lane.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { Bridge } from '../lib/index.mjs';
import { createSeeAdapter, eyestructSpot } from '../lib/adapters/eyestruct.mjs';
import * as agent from '../lib/profiles/agent.mjs';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FRAME = readFileSync(join(REPO_ROOT, 'tests', 'fixtures', 'eyes-frame.png'));

test('eyes adapter: URL mode delegates to spot and normalizes the eyestruct receipt', async () => {
    const calls = [];
    const see = createSeeAdapter({
        cwd: '/tmp/eyes-fixture',
        viewport: '1024x768',
        spot: async (o) => {
            calls.push(o);
            return {
                file: 'labs/.eyes-candidates/spot-app__home_1.png',
                bytes: 2048,
                elementsMapped: 12,
                exec: '/cache/chrome',
                note: 'candidate artifact',
            };
        },
    });
    const b = new Bridge({ name: 'app', see });
    assert.equal(b.canSee, true);
    assert.ok(agent.toolCatalog(b).some((t) => t.name === 'see'));

    const res = await b.see({ url: 'http://127.0.0.1:8080/home' });
    assert.equal(res.ok, true);
    // A client branches on `mode` (N39); an image must say it is one, and say
    // which lane took it, or two frames of one surface are indistinguishable.
    assert.equal(res.mode, 'image', 'an image descriptor carries its discriminator');
    assert.equal(res.provider, 'eyestruct', 'the capture names the lane that took the frame');
    assert.equal(res.path, 'labs/.eyes-candidates/spot-app__home_1.png');
    assert.equal(res.url, 'http://127.0.0.1:8080/home');
    assert.equal(res.mime, 'image/png');
    assert.equal(res.bytes, 2048);
    assert.equal(res.width, 1024);
    assert.equal(res.height, 768);
    assert.equal(res.elements, 12);
    assert.equal(res.exec, '/cache/chrome');
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'http://127.0.0.1:8080/home');
    assert.equal(calls[0].viewport, '1024x768');
});

test('eyes adapter: a spot refusal crosses as an honest value', async () => {
    const see = createSeeAdapter({
        spot: async () => ({ ok: false, reason: 'eyestruct[CAPTURE_TOO_SKELETAL]: capture is 12 bytes - likely a blank frame' }),
    });
    const b = new Bridge({ name: 'app', see });
    const res = await b.see({ url: 'http://127.0.0.1:8080/' });
    assert.equal(res.ok, false);
    assert.match(res.reason, /CAPTURE_TOO_SKELETAL/);
});

test('eyes adapter: session mode writes the live frame and names it like a spot', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'gamestruct-eyes-'));
    try {
        const see = createSeeAdapter({
            cwd: dir,
            viewport: '640x360',
            captureSession: async (session, o) => {
                assert.equal(session, 'http://127.0.0.1:9222/', 'a captureSession receives the endpoint too - one meaning');
                assert.equal(o.viewport, '640x360');
                return { png: FRAME, width: 640, height: 360, elementsMapped: 3 };
            },
        });
        const b = new Bridge({ name: 'session', see });
        const res = await b.see({ session: 'http://127.0.0.1:9222', url: 'http://127.0.0.1:6008/' });
        assert.equal(res.ok, true);
        assert.match(res.path, /^labs\/\.eyes-candidates\/spot-127\.0\.0\.1__session_\d+\.png$/);
        const abs = join(dir, res.path);
        assert.ok(existsSync(abs), 'the frame is on disk');
        assert.deepEqual(readFileSync(abs), FRAME, 'the bytes are the host frame, unchanged');
        assert.equal(res.bytes, FRAME.length);
        assert.ok(res.bytes >= 1024, 'a real screenshot, not a blank frame');
        assert.equal(res.width, 640);
        assert.equal(res.height, 360);
        assert.equal(res.elements, 3);
        assert.equal(res.url, 'http://127.0.0.1:6008/');
        assert.equal(res.mode, 'image');
        assert.equal(res.provider, 'session', 'a host capture is not eyestruct, and says so');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('eyes adapter: a session that hands back a path is passed through', async () => {
    const see = createSeeAdapter({
        captureSession: async () => ({ path: '/frames/live-7.png', bytes: 2048, width: 320, height: 200, elements: 4 }),
    });
    const b = new Bridge({ name: 'session', see });
    const res = await b.see({ session: 'ws://127.0.0.1:9222/devtools/browser/abc' });
    assert.equal(res.ok, true);
    assert.equal(res.path, '/frames/live-7.png');
    assert.equal(res.bytes, 2048);
    assert.equal(res.elements, 4);
});

test('eyes adapter: a blank session frame fails loudly, and no file is written', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'gamestruct-blank-'));
    try {
        const see = createSeeAdapter({
            cwd: dir,
            captureSession: async () => ({ png: Buffer.from([1, 2, 3]) }),
        });
        const b = new Bridge({ name: 'blank', see });
        const res = await b.see({ session: 'http://127.0.0.1:9222/' });
        assert.equal(res.ok, false);
        assert.match(res.reason, /CAPTURE_TOO_SKELETAL/);
        assert.ok(!existsSync(join(dir, 'labs', '.eyes-candidates')), 'a refused frame leaves no artifact');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('eyes adapter: an unbound capture refuses by name', async () => {
    const see = createSeeAdapter({ spot: null });
    const b = new Bridge({ name: 'blind-adapter', see });
    const url = await b.see({ url: 'http://127.0.0.1:8080/' });
    assert.equal(url.ok, false);
    assert.match(url.reason, /no spot is bound/);
    const session = await b.see({ session: 'http://127.0.0.1:9222/' });
    assert.equal(session.ok, false);
    assert.match(session.reason, /no session capture is bound/);
    const neither = await b.see();
    assert.equal(neither.ok, false);
    assert.match(neither.reason, /needs a url or a session/);
});

test('eyes adapter: the default spot names a missing eyestruct, never throws', async () => {
    const see = createSeeAdapter({ bin: 'eyestruct-not-installed-xyz' });
    const b = new Bridge({ name: 'no-eyestruct', see });
    const res = await b.see({ url: 'http://127.0.0.1:8080/' });
    assert.equal(res.ok, false);
    assert.match(res.reason, /is not on PATH/);
});


test('eyes adapter: the default spot drives the eyestruct CLI contract', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'gamestruct-spot-'));
    try {
        const bin = join(dir, 'eyestruct');
        writeFileSync(bin, '#!/bin/sh\nprintf \'%s\\n\' "$@" > "' + dir + '/args"\necho \'{"file":"labs/.eyes-candidates/spot-cli_1.png","bytes":4096,"elementsMapped":7}\'\n');
        chmodSync(bin, 0o755);
        const see = createSeeAdapter({ bin, cwd: dir, viewport: '900x600' });
        const b = new Bridge({ name: 'cli', see });
        const res = await b.see({ url: 'http://127.0.0.1:8080/x', theme: 'dark', noOverlay: true });
        assert.equal(res.ok, true);
        assert.equal(res.path, 'labs/.eyes-candidates/spot-cli_1.png');
        assert.equal(res.bytes, 4096);
        assert.equal(res.width, 900);
        assert.equal(res.height, 600);
        assert.equal(res.elements, 7);
        const args = readFileSync(join(dir, 'args'), 'utf8').trim().split('\n');
        assert.deepEqual(args, ['spot', 'http://127.0.0.1:8080/x', '--json', '--viewport', '900x600', '--theme', 'dark', '--no-overlay']);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('eyes adapter: session mode delegates to `spot --session` (eyestruct 1.4.0, one implementation)', async () => {
    const seen = [];
    const see = createSeeAdapter({
        viewport: '1280x800',
        spot: async (o) => {
            seen.push(o);
            return {
                file: 'labs/.eyes-candidates/spot-127.0.0.1__game_7.png',
                bytes: 5120,
                elementsMapped: 24,
                exec: 'session',
                session: true,
                url: 'http://127.0.0.1:8138/index.html',
                viewport: '1280x800',
            };
        },
    });
    const b = new Bridge({ name: 'live', see });
    const res = await b.see({ session: 'http://127.0.0.1:9222', label: 'world' });
    assert.equal(res.ok, true);
    // URL normalization is the adapter's: an endpoint without a path is still
    // the browser at that host.
    assert.equal(seen[0].session, 'http://127.0.0.1:9222/');
    assert.equal(res.path, 'labs/.eyes-candidates/spot-127.0.0.1__game_7.png');
    assert.equal(res.bytes, 5120);
    assert.equal(res.elements, 24);
    assert.equal(res.width, 1280);
    assert.equal(res.height, 800);
    assert.equal(res.url, 'http://127.0.0.1:8138/index.html', 'the page eyestruct actually captured, not the endpoint');
});

test('eyes adapter: the default spot drives `spot --session` on the CLI', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'gamestruct-session-'));
    try {
        const bin = join(dir, 'eyestruct');
        writeFileSync(bin, '#!/bin/sh\nprintf \'%s\\n\' "$@" > "' + dir + '/args"\necho \'{"file":"labs/.eyes-candidates/spot-live_1.png","bytes":4096,"elementsMapped":9,"session":true,"url":"http://127.0.0.1:8138/","viewport":"900x600"}\'\n');
        chmodSync(bin, 0o755);
        const see = createSeeAdapter({ bin, cwd: dir, viewport: '900x600' });
        const b = new Bridge({ name: 'cli-session', see });
        const res = await b.see({ session: 'ws://127.0.0.1:9222/devtools/browser/abc', sessionTarget: '8138' });
        assert.equal(res.ok, true);
        assert.equal(res.width, 900);
        assert.equal(res.elements, 9);
        assert.equal(res.url, 'http://127.0.0.1:8138/');
        const args = readFileSync(join(dir, 'args'), 'utf8').trim().split('\n');
        assert.deepEqual(args, ['spot', '--session', 'ws://127.0.0.1:9222/devtools/browser/abc', '--json', '--session-target', '8138', '--viewport', '900x600']);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('eyes adapter: a session endpoint is an endpoint, never an argv flag or a local read', async () => {
    const spot = eyestructSpot({ bin: 'gamestruct-no-such-bin-xyz' });
    for (const session of ['--output=/etc/passwd', '-x', 'file:///etc/passwd', 'javascript:alert(1)', 'world']) {
        const res = await spot({ session });
        assert.equal(res.ok, false, session);
        assert.match(res.reason, /must be a ws:\/\/ or http\(s\)/, 'refused by name, before the tool runs: ' + session);
    }
    // An empty session names nothing at all, so the refusal says so.
    const empty = await spot({ session: '' });
    assert.equal(empty.ok, false);
    assert.match(empty.reason, /needs a url or a session/);
    const ok = await spot({ session: 'ws://127.0.0.1:9222/devtools/browser/abc' });
    assert.match(ok.reason, /not on PATH/, 'a lawful endpoint reaches the tool (which is missing here)');
});

test('eyes adapter: a host may bind the live page, so an agent sees without naming an endpoint', async () => {
    const seen = [];
    const see = createSeeAdapter({
        session: 'http://127.0.0.1:9222',
        spot: async (o) => {
            seen.push(o);
            return { file: 'labs/.eyes-candidates/spot-live_2.png', bytes: 2048, elementsMapped: 3, url: 'http://127.0.0.1:8138/' };
        },
    });
    const b = new Bridge({ name: 'bound', see });
    // The agent lane passes only what the tool schema allows (label/full), so
    // the binding is what makes an agent's see a live capture.
    const res = await agent.toolCall(b, 'see', { label: 'world' });
    assert.equal(res.ok, true);
    assert.equal(seen[0].session, 'http://127.0.0.1:9222/');
    assert.equal(res.elements, 3);
    // A caller may still point at another session explicitly.
    await b.see({ session: 'http://127.0.0.1:9333/' });
    assert.equal(seen[1].session, 'http://127.0.0.1:9333/');
});

test('eyes adapter: a surface with no adapter stays blind and lists no see tool', async () => {
    const b = new Bridge({ name: 'blind' });
    assert.equal(b.canSee, false);
    const res = await b.see();
    assert.equal(res.ok, false);
    assert.match(res.reason, /no eyes/);
    assert.ok(!agent.toolCatalog(b).some((t) => t.name === 'see'));
});

test('eyes adapter: a see url is a url, never an argv flag or a local read', async () => {
    // A bin that does not exist proves the refusal happens BEFORE the spawn:
    // a bad url must not reach execFile at all.
    const spot = eyestructSpot({ bin: 'gamestruct-no-such-bin-xyz' });
    for (const url of ['--output=/etc/passwd', '-x', 'file:///etc/passwd', 'javascript:alert(1)', 'not a url']) {
        const res = await spot({ url });
        assert.equal(res.ok, false, url);
        assert.match(res.reason, /must be http\(s\)/, 'refused by name, before the tool runs: ' + url);
    }
    const http = await spot({ url: 'http://127.0.0.1:8080/' });
    assert.match(http.reason, /not on PATH/, 'a lawful url reaches the tool (which is missing here)');
});

test('eyes adapter: a caller cannot choose where the host writes', async () => {
    const seen = [];
    const see = createSeeAdapter({
        cwd: '/tmp/eyes-own',
        outDir: 'shots',
        spot: async (o) => { seen.push(o); return { ok: true, file: 'x.png', bytes: 2048, width: 10, height: 10 }; },
    });
    await see({ url: 'http://ok.test/', cwd: '/etc', outDir: '../../etc', format: 'webp' });
    assert.equal(seen[0].cwd, '/tmp/eyes-own', 'cwd is the adapter\'s');
    assert.equal(seen[0].outDir, 'shots', 'outDir is the adapter\'s');
    assert.equal(seen[0].format, 'png', 'the encoding is the adapter\'s');
    assert.equal(seen[0].url, 'http://ok.test/', 'the caller still names the page');
});
