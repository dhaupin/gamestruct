/**
 * gamestruct — the EYES adapter: one capture implementation, two modes.
 *
 * `see` is the optional fifth primitive (SPEC N22-N24): a descriptor, never
 * pixels on the wire. The family's capture lane is **eyestruct** (`spot`) --
 * one call, one PNG, an element map, candidate-only artifacts under
 * `labs/.eyes-candidates/`. This adapter is the reference bridge between the
 * two contracts:
 *
 *   const see = createSeeAdapter({ spot: eyestructSpot() })
 *   const bridge = new Bridge({ name: 'app', see })
 *   await bridge.see({ url: 'http://127.0.0.1:8080/' })
 *
 * Two modes, ONE implementation since eyestruct 1.4.0:
 *   - url:     see({ url })      -> `eyestruct spot --json <url>`
 *   - session: see({ session })  -> `eyestruct spot --session <endpoint> --json`
 *                                   (a live page's own pixels: a canvas whose
 *                                   state is not in its URL)
 *
 * A host may bind the session once -- `createSeeAdapter({ session: 'http://
 * 127.0.0.1:9222' })` -- so an agent's `see({ label })` captures the live page
 * without ever naming an endpoint: the agent asks to see, the host knows where
 * its browser is. `captureSession` stays as the override for a host that
 * already holds its own page handle.
 *
 * Zero dependencies. `spot` and `captureSession` are injected; the default
 * `spot` shells the `eyestruct` CLI, so gamestruct never imports it and a
 * host that has no eyes stays honestly blind (N22).
 */

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import path from 'node:path';

const execFileAsync = promisify(execFile);

// eyestruct refuses a frame under 1 KiB as likely blank; the adapter keeps
// the same floor so a failed session capture cannot pass as an image.
const MIN_CAPTURE_BYTES = 1024;

/**
 * The reference capture: shell `eyestruct spot <url> --json` and return its
 * parsed receipt (`{ file, bytes, elementsMapped, exec, ... }`).
 *
 * A missing binary is a named refusal, never a throw across the bridge: an
 * adopter without eyestruct simply has no eyes until it installs one.
 */
export function eyestructSpot(opts = {}) {
    const bin = opts.bin || 'eyestruct';
    const defaultTimeout = opts.timeoutMs || 120000;
    return async function spot(o = {}) {
        const args = ['spot'];
        if (o.session !== undefined && o.session !== null && o.session !== '') {
            // eyestruct 1.4.0 connects instead of launching: `spot --session
            // <ws-endpoint|cdp-url>` borrows a browser that is ALREADY showing
            // the page, captures it, and disconnects without closing it. The
            // endpoint is an argv VALUE, so it is validated like one -- a
            // value like `--output=/etc/x` would be read as a flag, and a
            // `file:` endpoint is not a browser.
            const endpoint = _sessionEndpoint(o.session);
            if (!endpoint) {
                return { ok: false, reason: 'a see session must be a ws:// or http(s):// endpoint, not ' + JSON.stringify(String(o.session)).slice(0, 60) };
            }
            args.push('--session', endpoint);
        } else {
            const url = o.url;
            if (!url) return { ok: false, reason: 'spot needs a url or a session' };
            // A url becomes an ARGV POSITIONAL, so it must be a url: a value
            // like `--output=/etc/x` (or `-x`) would be read as a flag by the
            // capture tool, and a `file:` url would read the host's disk.
            // Refuse both by name -- a `see` url can come from an agent.
            const scheme = _httpUrl(url);
            if (!scheme) {
                return { ok: false, reason: 'a see url must be http(s), not ' + JSON.stringify(String(url)).slice(0, 60) };
            }
            args.push(scheme);
        }
        args.push('--json');
        // Every option value is an ARGV VALUE, so a value shaped like a flag
        // (`--output=/etc/x`) must be refused here: `spot` would read it as an
        // option of its own and a `see` call could steer the capture tool. The
        // url and the session already had this guard; the flags did not.
        const flags = [
            ['--session-target', o.sessionTarget],
            ['--viewport', o.viewport],
            ['--theme', o.theme],
            ['--region', o.region],
            ['--headers', o.headers],
            ['--cookie', o.cookie],
            ['--no-overlay', o.noOverlay],
            ['--full-page', o.fullPage],
            ['--settle', o.settle],
            ['--format', o.format],
            ['--quality', o.quality],
        ];
        for (const [name, value] of flags) {
            if (value === undefined || value === null || value === false) continue;
            args.push(name);
            if (value === true) continue;
            const text = String(value);
            if (text.startsWith('-')) {
                return { ok: false, reason: 'a see option value must not be an argv flag: ' + name + '=' + text.slice(0, 60) };
            }
            args.push(text);
        }

        let stdout;
        try {
            ({ stdout } = await execFileAsync(bin, args, {
                cwd: o.cwd || opts.cwd || process.cwd(),
                timeout: o.timeoutMs || defaultTimeout,
                maxBuffer: 1024 * 1024,
            }));
        } catch (err) {
            if (err && err.code === 'ENOENT') {
                return { ok: false, reason: bin + ' is not on PATH (npm i -D eyestruct), or inject a spot' };
            }
            const detail = String((err && err.stderr) || (err && err.message) || '').trim();
            return { ok: false, reason: detail || ('spot exited with ' + (err && err.code)) };
        }
        try {
            return JSON.parse(stdout);
        } catch (err) {
            return { ok: false, reason: 'spot printed no JSON: ' + err.message };
        }
    };
}

/**
 * Build a `see(opts)` capture function for `new Bridge({ see })`.
 *
 * @param {object} [opts]
 * @param {Function} [opts.spot]            URL mode: `(o) => eyestruct spot JSON`.
 *                                          Defaults to `eyestructSpot(opts)`; pass
 *                                          `null` to bind no URL capture.
 * @param {Function} [opts.captureSession]  Session mode: `(session, o) =>`
 *                                          `{ png: Buffer|base64, width?, height?,
 *                                          elementsMapped? }` or a `{ path }`.
 * @param {string} [opts.cwd]               the artifact root (default: process cwd)
 * @param {string} [opts.outDir]            artifact dir (default: labs/.eyes-candidates)
 * @param {string} [opts.viewport]          WxH used for width/height (default: 1280x800)
 * @param {string} [opts.format]            png | webp (default: png)
 */
export function createSeeAdapter(opts = {}) {
    const defaults = {
        cwd: opts.cwd || process.cwd(),
        outDir: opts.outDir || 'labs/.eyes-candidates',
        viewport: opts.viewport || '1280x800',
        format: opts.format || 'png',
    };
    const spot = opts.spot === null ? null : (opts.spot || eyestructSpot(opts));
    const captureSession = typeof opts.captureSession === 'function' ? opts.captureSession : null;
    // A host may bind its live page once, so an agent's `see({ label })`
    // captures the session without naming an endpoint (the agent asks to see;
    // the host knows where its browser is).
    if (opts.session) defaults.session = opts.session;

    // The keys a CALLER may set. The artifact destination (`cwd`, `outDir`) and
    // the encoding (`format`) are the adapter's own: a caller that could set
    // them would choose where the host writes a file.
    const CALLER_KEYS = ['url', 'session', 'sessionTarget', 'label', 'full', 'viewport', 'theme', 'region',
        'headers', 'cookie', 'noOverlay', 'fullPage', 'settle', 'quality', 'timeoutMs'];

    return async function see(o = {}) {
        const call = Object.assign({}, defaults);
        for (const key of CALLER_KEYS) {
            if (o[key] !== undefined) call[key] = o[key];
        }
        if (call.session) {
            const endpoint = _sessionEndpoint(call.session);
            if (!endpoint) {
                return { ok: false, reason: 'a see session must be a ws:// or http(s):// endpoint, not ' + JSON.stringify(String(call.session)).slice(0, 60) };
            }
            call.session = endpoint;
            // An injected capture wins (a host that already holds its own page
            // handle); otherwise eyestruct 1.4.0's `spot --session` is the one
            // implementation both modes share.
            if (captureSession) {
                let raw;
                try {
                    raw = await captureSession(endpoint, call);
                } catch (err) {
                    return { ok: false, reason: 'the session capture threw: ' + (err && err.message ? err.message : String(err)) };
                }
                return fromSession(raw, call);
            }
            if (typeof spot !== 'function') return { ok: false, reason: 'no session capture is bound' };
            const spotOpts = Object.assign({}, call, { session: endpoint });
            if (!o.format) delete spotOpts.format;
            let raw;
            try {
                raw = await spot(spotOpts);
            } catch (err) {
                return { ok: false, reason: 'spot threw: ' + (err && err.message ? err.message : String(err)) };
            }
            return normalize(raw, call);
        }
        const url = call.url;
        if (!url) return { ok: false, reason: 'see needs a url or a session' };
        if (typeof spot !== 'function') return { ok: false, reason: 'no spot is bound' };
        const spotOpts = Object.assign({}, call, { url });
        if (!o.format) delete spotOpts.format;
        let raw;
        try {
            raw = await spot(spotOpts);
        } catch (err) {
            return { ok: false, reason: 'spot threw: ' + (err && err.message ? err.message : String(err)) };
        }
        return normalize(raw, call);
    };
}

/** Turn a live-session capture (bytes or a path) into the same descriptor. */
function fromSession(raw, call) {
    if (!raw || typeof raw !== 'object') return { ok: false, reason: 'the session capture returned no image' };
    if (raw.ok === false) return raw;
    if (raw.path || raw.file) {
        if (raw.bytes !== undefined && Number(raw.bytes) < MIN_CAPTURE_BYTES) return tooSkeletal(Number(raw.bytes));
        return normalize(raw, call, 'session');
    }
    if (!raw.png) return { ok: false, reason: 'the session capture returned neither png bytes nor a path' };

    const bytes = Buffer.isBuffer(raw.png)
        ? raw.png
        : (raw.png instanceof Uint8Array ? Buffer.from(raw.png) : Buffer.from(String(raw.png), 'base64'));
    if (bytes.length < MIN_CAPTURE_BYTES) return tooSkeletal(bytes.length);
    const dir = path.resolve(call.cwd, call.outDir);
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, artifactName(call));
    fs.writeFileSync(file, bytes);
    return normalize({
        file: path.relative(call.cwd, file),
        bytes: bytes.length,
        url: call.url,
        width: raw.width,
        height: raw.height,
        elementsMapped: raw.elementsMapped !== undefined ? raw.elementsMapped : (raw.elements !== undefined ? raw.elements : (Array.isArray(raw.map) ? raw.map.length : undefined)),
    }, call, 'session');
}

function tooSkeletal(bytes) {
    return { ok: false, reason: 'CAPTURE_TOO_SKELETAL: capture is ' + bytes + ' bytes - likely a blank frame' };
}

/** eyestruct's artifact shape, so a gamestruct frame is interchangeable. */
function artifactName(call) {
    const ext = call.format === 'webp' ? 'webp' : 'png';
    let host = 'local';
    let slug = 'session';
    try {
        const u = new URL(String(call.url || ''), 'file://local');
        host = (u.protocol === 'file:' ? 'file' : u.hostname) || 'local';
        slug = (u.pathname.replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '') || 'session').slice(0, 40);
    } catch {
        // A session with no url still names its artifact deterministically.
    }
    return 'spot-' + host + '__' + slug + '_' + Date.now() + '.' + ext;
}

/**
 * The SPEC N22-N24 descriptor, from eyestruct's receipt or a session result.
 *
 * `mode` is the discriminator N39 tells a client to branch on, so an image
 * says it is one: an image without it read as neither image nor structure to
 * a client that branches, and `mime` is not a substitute (N39 forbids stamping
 * a structure report with one). `provider` names the lane that took the frame
 * (`eyestruct` for spot, `session` for a host's own capture), so two frames of
 * one surface are distinguishable without guessing from the path.
 */
function normalize(raw, call, provider = 'eyestruct') {
    if (!raw || typeof raw !== 'object') return { ok: false, reason: 'the capture returned no image' };
    if (raw.ok === false) return raw;
    const file = raw.path || raw.file || null;
    const url = raw.url || call.url || null;
    if (!file && !url) return { ok: false, reason: 'the capture named no image (no path or url)' };

    const out = {
        ok: true,
        mode: 'image',
        provider: raw.provider || provider,
        mime: raw.mime || (call.format === 'webp' ? 'image/webp' : 'image/png'),
    };
    if (file) out.path = file;
    if (url) out.url = url;
    if (raw.bytes !== undefined && raw.bytes !== null) out.bytes = Number(raw.bytes);
    const dims = dimensions(raw, call);
    if (dims) {
        out.width = dims.width;
        out.height = dims.height;
    }
    const elements = raw.elementsMapped !== undefined
        ? raw.elementsMapped
        : (raw.elements !== undefined ? raw.elements : (Array.isArray(raw.map) ? raw.map.length : null));
    if (elements !== null) out.elements = elements;
    if (raw.exec) out.exec = raw.exec;
    if (raw.note) out.note = raw.note;
    return out;
}

function dimensions(raw, call) {
    if (raw.width && raw.height) return { width: Number(raw.width), height: Number(raw.height) };
    const m = /^(\d+)x(\d+)$/.exec(String(raw.viewport || call.viewport || ''));
    return m ? { width: Number(m[1]), height: Number(m[2]) } : null;
}

/**
 * The normalized live-session endpoint, or null when it is not one. eyestruct
 * takes a DevTools websocket (`ws://`) or a CDP http url (`http://host:port`)
 * and decides between them; anything else is not a browser to attach to.
 */
function _sessionEndpoint(value) {
    const text = String(value).trim();
    if (!text || text.startsWith('-')) return null;
    let parsed;
    try {
        parsed = new URL(text);
    } catch {
        return null;
    }
    const p = parsed.protocol;
    return (p === 'ws:' || p === 'wss:' || p === 'http:' || p === 'https:') ? parsed.href : null;
}

/** The normalized http(s) url, or null when it is not one. */
function _httpUrl(value) {
    const text = String(value).trim();
    if (!text || text.startsWith('-')) return null;
    let parsed;
    try {
        parsed = new URL(text);
    } catch {
        return null;
    }
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.href : null;
}
