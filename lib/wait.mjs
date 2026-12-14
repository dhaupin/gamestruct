// lib/wait.mjs — the boundary wait loop (SPEC N40).
//
// `wait_for` answers a predicate over the surface. A door that cannot park a
// thread (an embedded boundary, a browser page, a same-process host) can only
// poll -- but polling the SURFACE is the expensive half: every tick rebuilds
// and re-serializes the whole snapshot (rows, actions, the world) to answer a
// question that usually changed nothing. On a live globe that was 40 full
// walks a second while an agent waited.
//
// So the loop observes once, then asks the host for a cheap change MARK (an
// integer that moves when the surface or its ring moves) and re-observes only
// when it moves -- or when the heartbeat expires, so a surface that mutates
// without an event can never hang a wait. A host with no mark keeps the honest
// whole-surface poll.
//
// Zero dependencies.

/** How often the change mark is read when the surface is quiet. */
export const WAIT_STEP_MS = 25;

/** The longest a wait may go without re-observing the surface itself. */
export const WAIT_HEARTBEAT_MS = 250;

function _msg(e) {
    return e && e.message ? String(e.message) : String(e);
}

/**
 * Wrap a host's change-mark reader so a throwing mark cannot fail the wait
 * (N21: a boundary answers, it never throws). A broken mark degrades to the
 * whole-surface poll: slower, and still correct.
 */
function _mark(fn) {
    if (typeof fn !== 'function') return null;
    let broken = false;
    return () => {
        if (broken) return null;
        try {
            return fn();
        } catch (e) {
            broken = true;
            return null;
        }
    };
}

/**
 * observe -> test -> wait for the mark (or the heartbeat) -> observe ...
 *
 * @param {object} o
 * @param {function} o.observe      `() => snapshot`, synchronous (a boundary is)
 * @param {function} o.test         `(snapshot) => boolean | Promise<boolean>`
 * @param {function} [o.revision]   `() => number|string|null`, the cheap mark
 * @param {number}   o.deadline     absolute clock value after which it times out (required;
 *                                  a missing or non-finite value is already past)
 * @param {number}   [o.step]       mark-read interval (default 25 ms)
 * @param {number}   [o.heartbeat]  max age of an observation (default 250 ms)
 * @param {function} [o.now]        the clock (tests inject one)
 * @param {function} [o.sleep]      the sleeper (tests inject one)
 * @returns {Promise<{ok:boolean, reason?:string, snapshot:*}>}
 */
export async function awaitSurface(o = {}) {
    if (typeof o.observe !== 'function') {
        return { ok: false, reason: 'a wait needs an observe function' };
    }
    const test = o.test;
    const step = Number(o.step) > 0 ? Number(o.step) : WAIT_STEP_MS;
    const heartbeat = Math.max(Number(o.heartbeat) > 0 ? Number(o.heartbeat) : WAIT_HEARTBEAT_MS, step);
    const deadline = Number(o.deadline) || 0;
    const now = typeof o.now === 'function' ? o.now : Date.now;
    const sleep = typeof o.sleep === 'function' ? o.sleep : (ms) => new Promise((r) => setTimeout(r, ms));
    const mark = _mark(o.revision);

    // The mark is read BEFORE the observation it describes: a change landing
    // between the two costs one extra observe on the next tick, never a
    // change swallowed until the heartbeat.
    let seen = mark ? mark() : null;
    let snap = o.observe();
    let nextFull = now() + heartbeat;
    // `dirty` is set by every re-observe and cleared by a test. Testing an
    // unchanged snapshot again buys nothing, but testing only when the
    // IDENTITY changed would miss an in-place mutation (the same object with
    // new contents) -- the exact silent change the heartbeat exists for.
    let dirty = true;

    for (;;) {
        if (dirty) {
            dirty = false;
            let verdict;
            try {
                verdict = await test(snap);
            } catch (e) {
                return { ok: false, reason: 'the predicate threw: ' + _msg(e), snapshot: snap };
            }
            if (verdict) return { ok: true, snapshot: snap };
        }
        // Checked every tick, not only after a test: a quiet surface with a
        // mark may go many steps without re-observing, and a wait must still
        // reach its deadline.
        if (now() >= deadline) return { ok: false, reason: 'timeout', snapshot: snap };
        await sleep(step);
        if (!mark) {
            snap = o.observe();
            dirty = true;
            continue;
        }
        const r = mark();
        if (r == null) {
            snap = o.observe();
            dirty = true;
        } else if (r !== seen) {
            seen = r;
            snap = o.observe();
            nextFull = now() + heartbeat;
            dirty = true;
        } else if (now() >= nextFull) {
            snap = o.observe();
            nextFull = now() + heartbeat;
            dirty = true;
        }
    }
}
