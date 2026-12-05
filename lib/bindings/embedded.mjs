/**
 * gamestruct — the embedded binding (the third binding).
 *
 * A door in the SAME page or process as its client, behind a language
 * boundary that cannot marshal structured values: Godot's JavaScriptBridge,
 * Emscripten, a native addon, a Python C-extension. The wire bindings (HTTP,
 * MCP) assume a serializer at both ends; a boundary crossing has none, and
 * its failure modes are silent rather than loud.
 *
 * THE BOUNDARY LAW (SPEC N27) — live-verified on a wasm host, where all
 * three held at once:
 *
 *   1. a host callback's RETURN VALUE may not cross back at all (every type
 *      arrived as null), so a result must be PUBLISHED, never returned;
 *   2. a structured ARGUMENT may arrive as an opaque foreign handle (a JS
 *      object reached GDScript as a JavaScriptObject, not a Dictionary), so
 *      every payload must cross as JSON TEXT;
 *   3. an object literal that CONTAINS host callbacks does not survive the
 *      marshal (it landed as undefined), so the client facade must be built
 *      on the CLIENT side, never handed across as a host-side literal.
 *
 * So the shape is: JSON string in, JSON string published out, facade built
 * here. A callback runs synchronously, so the facade reads the side channel
 * back in the SAME turn — no await, no event loop, no race.
 *
 * Two halves, mirroring `http.createHandler`:
 *
 *   createDoor(bridge, opts)          the HOST side (reference): the three
 *                                     primitives returning JSON strings, for
 *                                     a host to publish on its side channel.
 *   createFacade({callbacks, read})   the CLIENT side: raw host callbacks
 *                                     plus a side-channel reader -> the four
 *                                     primitives returning parsed objects.
 *
 * The side channel is INJECTED, never assumed: `read` is the host's own
 * reader (Godot's `window.__synAgentResult`, a shared buffer, a native
 * getter). Naming a host's global here would bake one implementation into
 * the contract — the same reason the DOM adapter duck-types instead of
 * importing jsdom.
 *
 * Zero dependencies.
 */

import { evaluatePredicate } from '../predicates.mjs';
import { awaitSurface } from '../wait.mjs';

/** The primitives an embedded door serves synchronously. `see` is optional. */
export const PRIMITIVES = Object.freeze(['observe', 'act', 'wait_for', 'events']);

function _message(e) {
    return e && e.message ? e.message : String(e);
}

/**
 * Decode a value that crossed the boundary. A JSON string is parsed; a native
 * value (a same-process host, tests) passes through; anything unparseable is
 * null, so a caller refuses honestly instead of acting on garbage.
 */
function _decode(raw) {
    if (raw === undefined || raw === null) return null;
    if (typeof raw !== 'string') return raw;
    const text = raw.trim();
    if (!text) return null;
    try { return JSON.parse(text); } catch { return null; }
}

/**
 * The HOST side (reference). Build a door whose methods return JSON STRINGS,
 * ready to be published on a side channel by a host behind a language
 * boundary. This is what `createFacade` reads back.
 *
 * @param {Bridge} bridge
 * @param {object} [opts]
 * @param {function} [opts.stringify]  a JSON serializer (defaults to JSON.stringify)
 * @returns {{observe: Function, act: Function, events: Function, see?: Function}}
 */
export function createDoor(bridge, opts = {}) {
    if (!bridge || typeof bridge.observe !== 'function') {
        throw new Error('createDoor: a Bridge is required');
    }
    const stringify = typeof opts.stringify === 'function' ? opts.stringify : JSON.stringify;

    const door = {
        observe() {
            return stringify(bridge.observe());
        },
        revision() {
            // N40: the cheap change mark a boundary wait polls instead of the
            // whole surface. The ring's frame moves on every event, so a host
            // that publishes this one integer gives the client's wait_for the
            // event stream without re-serializing the snapshot.
            const frame = bridge.ring ? bridge.ring.frame : 0;
            return stringify({ rev: frame });
        },
        act(payload) {
            const p = _decode(payload);
            if (p == null) return stringify({ ok: false, reason: 'act requires a payload' });
            let out;
            if (typeof p === 'string') out = bridge.act(p);
            else if (typeof p === 'object' && p.id) out = bridge.act(String(p.id), p.verb, p.value);
            else return stringify({ ok: false, reason: 'act requires an id' });
            if (out && typeof out.then === 'function') {
                // A promise stringifies to `{}`, so a caller would read an
                // empty object and believe the act was a silent no-op. The
                // boundary is synchronous: refuse it by name (N21).
                return stringify({
                    ok: false,
                    reason: 'the act handler is async; the embedded boundary is synchronous (bind a sync handler, or publish the result yourself)',
                });
            }
            return stringify(out);
        },
        events(since) {
            const n = Number(_decode(since));
            return stringify(bridge.events(Number.isFinite(n) ? n : -1));
        },
    };
    // The eyes are async on the host (a capture renders a frame); a host that
    // has none simply never binds `see`, and the facade refuses honestly.
    if (bridge.canSee) {
        door.see = (payload) => {
            const p = _decode(payload) || {};
            return bridge.see(p).then((res) => stringify(res));
        };
    }
    return door;
}

/**
 * The CLIENT side. Wrap a host's raw callbacks (each `(jsonString) => void`)
 * plus a side-channel reader into the four primitives, returning PARSED
 * objects. Every failure is an honest `{ ok:false, reason }` value — a
 * missing callback, a throwing callback, an empty publish, malformed JSON —
 * never a throw into the caller's loop.
 *
 * @param {object} opts
 * @param {object} opts.callbacks  `{ observe, act, events, see? }` host callbacks
 * @param {function} opts.read     `() => string` the host's side-channel reader
 * @param {function} [opts.clear]  `() => void` the host's side-channel
 *   invalidator, called before every invoke. A stateful channel would
 *   otherwise return the previous publish when a callback dies without
 *   publishing, which reads as a success that never happened (N27).
 * @param {function} [opts.parse]  a JSON parser (defaults to JSON.parse)
 * @returns {{observe: Function, act: Function, waitFor: Function, events: Function, see: Function}}
 */
export function createFacade(opts = {}) {
    const callbacks = opts.callbacks || {};
    const read = typeof opts.read === 'function' ? opts.read : null;
    const clear = typeof opts.clear === 'function' ? opts.clear : null;
    const parse = typeof opts.parse === 'function' ? opts.parse : JSON.parse;

    /**
     * The side channel is STATEFUL: it keeps the last publish until the next
     * one overwrites it. A callback that dies mid-run (a host-side error, a
     * collected create_callback, a publish that never happens) leaves the
     * PREVIOUS result sitting there, and a naive read hands it back as if it
     * were fresh -- an agent would believe a click landed when nothing ran.
     *
     * So the channel is invalidated BEFORE the invoke, never compared after
     * it: two identical `observe` polls are legitimate, so a value comparison
     * cannot tell "fresh" from "stale". `clear` is the host's own invalidator
     * (Godot: `window.__synAgentResult = undefined`); a host that injects
     * only `read` keeps the old behavior, and this facade cannot invent a
     * clear for a channel it does not own.
     */
    function invalidate() {
        if (!clear) return;
        try {
            clear();
        } catch (e) {
            // A throwing invalidator is not worth failing the call over: the
            // read below still refuses honestly on an empty channel.
        }
    }

    /**
     * The host's cheap change mark (N40), normalized. A host publishes it in
     * whatever shape is cheapest across ITS boundary: a bare number, a numeric
     * string, or a tiny JSON object (`{"rev": n}` / `{"frame": n}`). Anything
     * else -- a missing value, a throw, an async answer a synchronous wait
     * cannot await -- reads as "no mark", and the wait falls back to the
     * whole-surface poll.
     */
    function markOf(raw) {
        if (raw === undefined || raw === null) return null;
        if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
        if (typeof raw === 'string') {
            const text = raw.trim();
            if (!text) return null;
            const direct = Number(text);
            if (Number.isFinite(direct)) return direct;
            try {
                const obj = parse(text);
                return obj && typeof obj === 'object' ? _markIn(obj) : null;
            } catch (e) {
                return null;
            }
        }
        if (typeof raw === 'object') return _markIn(raw);
        return null;
    }

    function _markIn(obj) {
        const value = obj.rev !== undefined ? obj.rev : obj.frame;
        const mark = Number(value);
        return Number.isFinite(mark) ? mark : null;
    }

    /**
     * Read the host's mark. A host may hand it back from the callback (a page
     * wrapper that calls the hook and returns the published text) or publish it
     * on the side channel and return nothing (the N27 shape every other verb
     * uses), so the side channel is the fallback -- read in the same turn,
     * exactly as `readResult` does.
     */
    function revisionMark() {
        const fn = callbacks.revision;
        if (typeof fn !== 'function') return null;
        let raw;
        try {
            raw = fn();
        } catch (e) {
            return null;
        }
        if (raw && typeof raw.then === 'function') return null;
        const direct = markOf(raw);
        if (direct !== null) return direct;
        let published;
        try {
            published = read ? read() : null;
        } catch (e) {
            return null;
        }
        return markOf(published);
    }

    /** Read the host's published JSON back in the same turn. */
    function readResult(what) {
        if (!read) return { ok: false, reason: 'the embedded door has no side channel' };
        let raw;
        try {
            raw = read();
        } catch (e) {
            return { ok: false, reason: 'the side channel threw: ' + _message(e) };
        }
        if (raw === undefined || raw === null || raw === '') {
            return { ok: false, reason: 'the host published no ' + what + ' result' };
        }
        let parsed;
        try {
            parsed = parse(String(raw));
        } catch (e) {
            return { ok: false, reason: 'the host published malformed JSON: ' + _message(e) };
        }
        if (!parsed || typeof parsed !== 'object') {
            // A host that publishes a bare number/string is a broken door, not
            // a snapshot: refuse it rather than hand a scalar to the caller.
            return { ok: false, reason: 'the host published a non-object ' + what + ' result' };
        }
        return parsed;
    }

    /** Invoke a host callback, turning a missing/throwing one into a refusal. */
    function invoke(name, arg) {
        const fn = callbacks[name];
        if (typeof fn !== 'function') {
            return { ok: false, reason: 'the embedded door has no "' + name + '" callback' };
        }
        invalidate();
        try {
            fn(arg === undefined ? '' : arg);
        } catch (e) {
            return { ok: false, reason: 'the "' + name + '" callback threw: ' + _message(e) };
        }
        return null;
    }

    return {
        /** True when the host bound a `see` callback (the surface has eyes). */
        get canSee() {
            return typeof callbacks.see === 'function';
        },
        observe() {
            const err = invoke('observe');
            return err || readResult('observe');
        },
        act(id, verb, value) {
            // Accept the DoorClient shape `act(id, verb, value)` and the object
            // shape `act({ id, verb, value })`; the payload crosses as JSON text.
            const payload = id && typeof id === 'object' ? id : { id, verb, value };
            let text;
            try {
                text = JSON.stringify(payload);
            } catch (e) {
                // A value no serializer can carry is a refusal, not a throw
                // into the client's loop (N21).
                return { ok: false, reason: 'the act payload is not JSON-serializable: ' + _message(e) };
            }
            const err = invoke('act', text);
            return err || readResult('act');
        },
        events(since) {
            const cursor = since === undefined || since === null ? -1 : since;
            const err = invoke('events', JSON.stringify(cursor));
            return err || readResult('events');
        },
        // wait_for cannot park a host thread at a boundary, so it polls -- but
        // it polls the host's CHANGE MARK, not the surface (N40): observe()
        // rebuilds and re-serializes the whole snapshot, and a wait that sees
        // nothing new has no reason to pay for that 40 times a second. A host
        // that offers no mark keeps the honest whole-surface poll, and the
        // heartbeat re-observes either way, so a silent mutation cannot hang.
        async waitFor(predicate, timeoutMs = 5000, o = {}) {
            let since = -1;
            // The ring lives on the door; `event` reads it through the host's
            // own `events` callback (the boundary is synchronous, so the
            // published value is readable in the same turn).
            const ctx = {
                get since() { return since; },
                events: (from) => {
                    const res = this.events(from);
                    return res && Array.isArray(res.events) ? res.events : [];
                },
            };
            const test = typeof predicate === 'function'
                ? predicate
                : (snap) => evaluatePredicate(snap, predicate || {}, ctx);
            const res = await awaitSurface({
                observe: () => {
                    const snap = this.observe();
                    if (since < 0 && snap && typeof snap === 'object') since = Number(snap.frame) || 0;
                    return snap;
                },
                revision: revisionMark,
                test,
                deadline: Date.now() + Math.max(0, Number(timeoutMs) || 0),
                step: o.step,
                heartbeat: o.heartbeat,
            });
            if (!res.ok) return res;
            return { ok: true, frame: res.snapshot && res.snapshot.frame, snapshot: res.snapshot };
        },
        async see(o = {}) {
            const fn = callbacks.see;
            if (typeof fn !== 'function') return { ok: false, reason: 'this surface has no eyes' };
            invalidate();
            let out;
            try {
                out = fn(JSON.stringify(o || {}));
            } catch (e) {
                return { ok: false, reason: 'the "see" callback threw: ' + _message(e) };
            }
            // A host may publish asynchronously (a capture renders a frame).
            if (out && typeof out.then === 'function') {
                try {
                    out = await out;
                } catch (e) {
                    return { ok: false, reason: 'the capture failed: ' + _message(e) };
                }
            }
            // A same-process host may hand the JSON straight back.
            if (typeof out === 'string' && out.trim()) {
                try {
                    return parse(out);
                } catch (e) {
                    return { ok: false, reason: 'the host published malformed JSON: ' + _message(e) };
                }
            }
            return readResult('see');
        },
    };
}
