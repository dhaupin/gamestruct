/**
 * gamestruct — the predicate vocabulary (SPEC N34).
 *
 * `wait_for` takes a predicate, and N3/N28 already say a predicate that
 * crosses a transport is DATA. Neither said WHICH data, so every world
 * invented its own language and a brain could not discover it. This module is
 * the shared core: keys every conforming door evaluates over the snapshot it
 * already serves, plus the shallow field match N28 always allowed.
 *
 *   wait_for({ handle_present: 'ui:start' })
 *   wait_for({ text_contains: 'Start' })
 *   wait_for({ value_equals: { handle: 'ui:volume', value: 75 } })
 *   wait_for({ role_present: 'button' })
 *   wait_for({ event: 'approval' })
 *   wait_for({ summary: { actionable: 0 } })
 *   wait_for({ in_world: true })          // a shallow snapshot field
 *
 * A world MAY add its own top-level fields (they travel in `observe()` and in
 * the advertised `predicates` list); a key that is neither core nor a field of
 * the current snapshot simply never matches, so `wait_for` times out honestly
 * (N3) instead of resolving on a typo.
 *
 * Zero dependencies.
 */

/** The keys every conforming door evaluates (N34). */
export const CORE_PREDICATES = Object.freeze([
    'handle_present',
    'handle_absent',
    'text_contains',
    'value_equals',
    'role_present',
    'event',
    'summary',
]);

/**
 * The vocabulary a snapshot supports: the core keys plus every top-level field
 * the snapshot carries (the shallow match N28 allows). `observe()` publishes
 * this (N29), so a client can refuse to send a key the door does not know.
 */
export function predicateKeys(snapshot) {
    const keys = new Set(CORE_PREDICATES);
    if (snapshot && typeof snapshot === 'object') {
        for (const [k, v] of Object.entries(snapshot)) {
            // Only the fields a shallow match can actually satisfy. A
            // reference-compared `nodes`/`meta` would advertise a key that can
            // never be true, which is worse than not advertising it.
            if (v === null || typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') keys.add(k);
        }
    }
    return [...keys];
}

/**
 * Evaluate a predicate against a snapshot. Every key must hold.
 *
 * @param {object} snapshot   an `observe()` result
 * @param {object} predicate  the field-match object (N28)
 * @param {object} [ctx]
 * @param {Function} [ctx.events]  `(since) => events[]` (for the `event` key)
 * @param {number}   [ctx.since]   the cursor the wait started at
 * @returns {boolean}
 */
export function evaluatePredicate(snapshot, predicate, ctx = {}) {
    // A REFUSAL is not a state (N3): a dead door must not satisfy anything.
    if (!snapshot || snapshot.ok === false) return false;
    if (!predicate || typeof predicate !== 'object' || Array.isArray(predicate)) return false;
    for (const key of Object.keys(predicate)) {
        if (!_matchesOne(snapshot, key, predicate[key], ctx)) return false;
    }
    return true;
}

function _matchesOne(snap, key, want, ctx) {
    switch (key) {
        case 'handle_present':
            return _hasHandle(snap, want);
        case 'handle_absent':
            return !_hasHandle(snap, want);
        case 'text_contains':
            return _nodes(snap).some((n) => _contains(n.name, want) || _contains(n.value, want));
        case 'value_equals':
            return _valueEquals(snap, want);
        case 'role_present':
            return _nodes(snap).some((n) => n.role === want);
        case 'event':
            return _eventSince(ctx, want);
        case 'summary': {
            if (!want || typeof want !== 'object' || Array.isArray(want)) return false;
            const have = snap.summary || {};
            return Object.keys(want).every((k) => have[k] === want[k]);
        }
        default:
            // N28: any other key is a shallow match on a snapshot field.
            return snap[key] === want;
    }
}

function _nodes(snap) {
    return Array.isArray(snap.nodes) ? snap.nodes : [];
}

function _hasHandle(snap, want) {
    const id = String(want);
    return _nodes(snap).some((n) => String(n.id) === id);
}

function _valueEquals(snap, want) {
    if (!want || typeof want !== 'object' || Array.isArray(want)) return false;
    const node = _nodes(snap).find((n) => String(n.id) === String(want.handle));
    return !!node && node.value === want.value;
}

function _eventSince(ctx, want) {
    if (typeof ctx.events !== 'function') return false;
    const name = String(want);
    const since = ctx.since === undefined ? -1 : ctx.since;
    let events;
    try {
        events = ctx.events(since);
    } catch (e) {
        return false;
    }
    if (!Array.isArray(events)) return false;
    return events.some((e) => {
        if (!e || typeof e !== 'object') return false;
        if (String(e.kind) === name) return true;
        return !!e.detail && (e.detail.event === name || e.detail.kind === name);
    });
}

function _contains(hay, needle) {
    if (hay === null || hay === undefined) return false;
    return String(hay).toLowerCase().includes(String(needle).toLowerCase());
}
