/**
 * gamestruct — the Bridge (the door).
 *
 * A Bridge is the ONE object both lanes hold. It owns the semantic Tree, the
 * EventRing, and a registry of act-handlers keyed by handle. It exposes the
 * four primitives the spec names:
 *
 *   observe()                  -> a snapshot of the tree (+ focus, + summary)
 *   act(id, verb, value?)      -> do one thing by stable handle
 *   waitFor(predicate, ms)     -> block until a condition holds or time out
 *   events(sinceFrame)         -> what happened since a cursor
 *   see(opts?)                 -> a visual capture of the surface (the EYES)
 *
 * `see` is the fifth, OPTIONAL primitive: a surface whose host can render
 * pixels (a game viewport, a browser page) registers a capture function and
 * answers `see()` with a frame the agent reads with its OWN vision. A surface
 * with no renderer honestly reports `{ ok:false, reason:'this surface has no
 * eyes' }` -- never a fake image. The capture returns a small descriptor
 * (`{ ok, path?, url?, mime?, bytes?, width?, height?, ... }`), never the
 * pixel bytes: the frame stays on the host and the wire stays small.
 *
 * A "host" adapts a real world to a Bridge by (a) building the tree and
 * (b) registering handlers. The host never touches the lanes; the lanes
 * never touch the host. This is the whole trick.
 *
 * Zero dependencies.
 */

import { Tree } from './tree.mjs';
import { EventRing } from './events.mjs';
import { ACTIONS, ROLES } from './roles.mjs';
import { evaluatePredicate, predicateKeys } from './predicates.mjs';
import { isAwaitingApproval } from './approval.mjs';

/** The largest encoded `data:` URL a capture may answer with (N23). */
export const DATA_URL_MAX = 2 * 1024 * 1024;

/** A lawful `data:` capture: an image, base64, no whitespace. */
const DATA_URL_RE = /^data:image\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]+$/i;

/**
 * An image type a browser executes as a DOCUMENT, not as a bitmap. An SVG can
 * carry `<script>` and an event handler, so an `image/svg+xml` data URL is a
 * script URL wearing an image type: following it runs the world's markup in
 * the client's origin. N23 refuses it by name.
 */
const SCRIPTABLE_IMAGE_RE = /^data:image\/svg(?:\+xml)?[;,]/i;

export class Bridge {
    /**
     * @param {object} [opts]
     * @param {Tree}   [opts.tree]      an existing tree (else an empty one)
     * @param {EventRing} [opts.ring]   an existing ring (else a fresh one)
     * @param {string} [opts.name]      a display name for the surface
     * @param {object} [opts.meta]      free-form surface metadata
     * @param {Function} [opts.see]     the capture fn (the eyes); see onSee()
     */
    constructor(opts = {}) {
        this.tree = opts.tree || new Tree({ id: 'root', role: ROLES.REGION, name: opts.name || 'surface' });
        this.ring = opts.ring || new EventRing(opts.capacity || 256);
        this.name = opts.name || 'surface';
        this.meta = opts.meta && typeof opts.meta === 'object' ? opts.meta : {};
        this._handlers = new Map(); // handle -> { verb: fn }
        this._approvals = new Map(); // token -> { token, handle, verb, summary }
        this._onApproval = null; // the host's decision resolver (N35)
        this._focus = this.tree.root;
        this._closed = false;
        this._see = typeof opts.see === 'function' ? opts.see : null; // the eyes
    }

    // ---- handlers ---------------------------------------------------------

    /**
     * Register a handler for a handle. `handlers` maps a verb (or a role's
     * default verb) to a function `(value, ctx) => result`.
     *
     *   bridge.on('ui:start', { activate: () => startGame() })
     *
     * The result may be `undefined` (success), a value, or
     * `{ ok:false, reason }` (an honest refusal).
     */
    on(handle, handlers) {
        const key = String(handle);
        const existing = this._handlers.get(key) || {};
        this._handlers.set(key, Object.assign(existing, handlers || {}));
        return this;
    }

    /** True when a handle has a live handler (the node is operable). */
    isOperable(id) {
        const h = this._handlers.get(String(id));
        return !!h && Object.keys(h).length > 0;
    }

    // ---- the four primitives ---------------------------------------------

    /** observe() -> a snapshot: the tree, the current focus, and a summary. */
    observe() {
        const focusNode = this.tree.get(this._focus);
        // ONE traversal: `summary` used to call `tree.list()` again, so every
        // poll allocated the whole node array twice (a 64k-node surface paid it
        // on every agent tick).
        const live = this.tree.list();
        const snap = {
            ok: true,
            surface: this.name,
            // A snapshot is DATA, not a window into the tree: a consumer that
            // wrote to `snap.nodes[0].name` (or `snap.meta`) used to mutate the
            // surface both lanes read. The copies are shallow (a node is flat)
            // and cost one small object per node.
            meta: Object.assign({}, this.meta),
            frame: this.ring.frame,
            focus: focusNode ? focusNode.id : null,
            // Capabilities travel with the snapshot (N29): a remote client
            // learns whether this surface has eyes before it offers the tool.
            canSee: this.canSee,
            summary: summaryOf(live, this._focus),
            nodes: live.map(snapshotNode),
        };
        // The predicate vocabulary travels too (N34), so a client can refuse to
        // send a key this door does not know instead of waiting out a timeout.
        snap.predicates = predicateKeys(snap);
        return snap;
    }

    /**
     * act(id, verb?, value?) -> the result of one action.
     * The verb defaults to the node's declared default action.
     */
    act(id, verb, value) {
        if (this._closed) return { ok: false, reason: 'the bridge is closed' };
        const node = this.tree.get(String(id));
        if (!node) return { ok: false, reason: 'no such handle: ' + id };
        if (node.disabled) return { ok: false, reason: 'the node is disabled: ' + id };
        const chosen = verb || (node.actions[0] || ACTIONS.ACTIVATE);
        if (!node.actions.includes(chosen)) {
            return { ok: false, reason: 'the node does not accept "' + chosen + '": ' + id };
        }
        const handler = this._handlers.get(String(id));
        const fn = handler && handler[chosen];
        if (typeof fn !== 'function') {
            return { ok: false, reason: 'no handler for "' + chosen + '" on ' + id };
        }
        // A handler may be async (a remote door call). `act` stays sync for a
        // sync host and returns a promise for an async one, so `await act()`
        // is always correct and a refusal still refuses.
        const finish = (out) => {
            if (out && typeof out === 'object' && out.ok === false) {
                // A gated act parks itself (N35): the refusal names a token,
                // and the bridge records the pending item so a human can sign
                // it off. The refusal is still the answer to this act.
                if (isAwaitingApproval(out) && out.approval) this.park(out.approval);
                return out;
            }
            this.ring.change(node.id, chosen, value === undefined ? null : value, { role: node.role, name: node.name });
            return { ok: true, id: node.id, verb: chosen, detail: out === undefined ? null : out };
        };
        let out;
        try {
            out = fn(value, { bridge: this, node });
        } catch (e) {
            return { ok: false, reason: 'the handler threw: ' + (e && e.message ? e.message : String(e)) };
        }
        if (out && typeof out.then === 'function') {
            return out.then(finish, (e) => ({
                ok: false,
                reason: 'the handler threw: ' + (e && e.message ? e.message : String(e)),
            }));
        }
        return finish(out);
    }

    /**
     * waitFor(predicate, timeoutMs) -> resolves when `predicate(observe())`
     * is truthy, or with `{ ok:false, reason:'timeout' }`. `predicate` may be
     * a function or a shallow object of expected snapshot fields.
     */
    waitFor(predicate, timeoutMs = 5000, opts = {}) {
        const step = opts.step || 25;
        const deadline = Date.now() + Math.max(0, Number(timeoutMs) || 0);
        // The `event` key reads the ring from the cursor this wait started at,
        // so an event that already happened does not satisfy it.
        const since = this.ring.frame;
        const ctx = { events: (from) => this.ring.since(from), since };
        const test = typeof predicate === 'function'
            ? predicate
            : (snap) => evaluatePredicate(snap, predicate || {}, ctx);
        return new Promise((resolve) => {
            const tick = () => {
                const snap = this.observe();
                let verdict;
                try {
                    verdict = test(snap);
                } catch (e) {
                    // A predicate that throws must not crash the timer (a
                    // throw inside setTimeout is an uncaught exception) and
                    // must not reject the wait: it is an honest refusal.
                    return resolve({ ok: false, reason: 'the predicate threw: ' + _msg(e), snapshot: snap });
                }
                // A promise is ALWAYS truthy, so an async predicate would
                // resolve ok:true before its own answer existed -- a false
                // success (N3). Await it instead.
                Promise.resolve(verdict).then((ok) => {
                    if (ok) return resolve({ ok: true, frame: snap.frame, snapshot: snap });
                    if (Date.now() >= deadline) {
                        return resolve({ ok: false, reason: 'timeout', snapshot: snap });
                    }
                    setTimeout(tick, step);
                }, (e) => resolve({ ok: false, reason: 'the predicate threw: ' + _msg(e), snapshot: snap }));
            };
            tick();
        });
    }

    /** events(sinceFrame) -> the ring after a cursor. */
    events(sinceFrame = -1) {
        return { ok: true, frame: this.ring.frame, events: this.ring.since(sinceFrame) };
    }

    // ---- the eyes (the optional fifth primitive) --------------------------

    /**
     * Register the capture function (the host's eyes). `fn(opts)` returns a
     * capture descriptor `{ ok, path?, url?, mime?, bytes?, width?, height? }`
     * (async allowed). A host with a renderer calls this once at build time;
     * a host without one never does, and `see()` stays an honest refusal.
     */
    onSee(fn) {
        this._see = typeof fn === 'function' ? fn : null;
        return this;
    }

    /** True when this surface has eyes (a capture function is registered). */
    get canSee() {
        return typeof this._see === 'function';
    }

    /**
     * see(opts) -> a visual capture of the surface. Forwards to the host's
     * capture function; a surface with no eyes refuses honestly. A capture
     * that resolves to nothing (or a bad shape) is an honest failure, never a
     * silent success with no image.
     */
    async see(opts = {}) {
        if (this._closed) return { ok: false, reason: 'the bridge is closed' };
        if (typeof this._see !== 'function') {
            return { ok: false, reason: 'this surface has no eyes' };
        }
        let out;
        try {
            out = await this._see(opts);
        } catch (e) {
            return { ok: false, reason: 'the capture threw: ' + (e && e.message ? e.message : String(e)) };
        }
        if (!out || typeof out !== 'object') {
            return { ok: false, reason: 'the capture returned no image' };
        }
        if (out.ok === false) return out;
        // A capture may answer a LABELED PERCEPTION TREE instead of pixels
        // (N39): a headless server has a world and a UI but no renderer, and
        // the honest answer is the handles `act` accepts, not a fake image.
        // The label is what keeps it from passing as a photograph.
        const structured = out.mode === 'structure';
        if (!out.path && !out.url && !structured) {
            return { ok: false, reason: 'the capture named no image (no path or url)' };
        }
        if (structured) {
            const lists = [out.world, out.ui, out.nodes, out.entries].filter((v) => Array.isArray(v));
            if (!lists.length) {
                return { ok: false, reason: 'a structure capture must carry the handles it describes (world/ui/nodes)' };
            }
        }
        // A browser strips leading C0 controls and spaces before parsing a URL
        // and removes tabs/newlines INSIDE the scheme, so " javascript:x" and
        // "java\nscript:x" are both live script URLs. A capture URL carries no
        // whitespace of its own, so a padded or control-bearing value is
        // refused rather than normalized (normalizing would launder the intent
        // and hide it from the check below).
        if (out.url) {
            const rawUrl = String(out.url);
            if (rawUrl !== rawUrl.trim() || /[\u0000-\u001f\u007f]/.test(rawUrl)) {
                return { ok: false, reason: 'a see url must not carry leading, trailing or control whitespace (N23)' };
            }
        }
        // A script URL is never an image; refuse it by name rather than hand a
        // client something that executes when it is followed.
        if (out.url && /^(javascript|vbscript):/i.test(String(out.url))) {
            return { ok: false, reason: 'a see url must not be a script url (N23)' };
        }
        // A `data:` URL is lawful (N23) so a browser can have eyes without a
        // filesystem -- but bounded, and only an image. A refusal is named,
        // never a truncated or silently re-encoded frame.
        if (out.url && String(out.url).slice(0, 5).toLowerCase() === 'data:') {
            const url = String(out.url);
            if (SCRIPTABLE_IMAGE_RE.test(url)) {
                return { ok: false, reason: 'an svg capture is a document, not an image: it can carry script (N23)' };
            }
            if (!DATA_URL_RE.test(url)) {
                return { ok: false, reason: 'a data: capture must be data:image/<type>;base64,<payload> (N23)' };
            }
            if (url.length > DATA_URL_MAX) {
                return { ok: false, reason: 'the capture exceeds the data-URL ceiling of ' + DATA_URL_MAX + ' characters (N23)' };
            }
        }
        const res = Object.assign({ ok: true }, structured ? {} : { mime: out.mime || 'image/png' }, out);
        // The caller's label rides the result even when the capture fn does not
        // echo it, so the ring event is self-describing.
        if (res.label === undefined && opts && opts.label !== undefined) res.label = opts.label;
        // Seeing is an event both lanes can read (the human lane's live region
        // and the agent lane's cursor), so a capture is not a silent side effect.
        // The EVENT carries a summary, never the pixels: a data URL can be 2 MiB
        // and the ring keeps 256 entries, so retaining payloads here would cost
        // half a gigabyte and re-serialize it on every poll.
        if (structured) {
            this.ring.push('state', {
                id: 'surface:eyes',
                field: 'see',
                mode: 'structure',
                label: res.label,
                world: Array.isArray(res.world) ? res.world.length : 0,
                ui: Array.isArray(res.ui) ? res.ui.length : 0,
            });
            return res;
        }
        const isData = typeof res.url === 'string' && res.url.slice(0, 5).toLowerCase() === 'data:';
        this.ring.push('state', {
            id: 'surface:eyes',
            field: 'see',
            mime: res.mime,
            path: res.path,
            url: isData ? '(data url, ' + res.url.length + ' chars)' : res.url,
            bytes: res.bytes,
            width: res.width,
            height: res.height,
            label: res.label,
        });
        return res;
    }

    // ---- focus ------------------------------------------------------------

    /** Move focus to a handle (the human lane's "move to"; the agent's focus). */
    focus(id) {
        const node = this.tree.get(String(id));
        if (!node) return { ok: false, reason: 'no such handle: ' + id };
        this._focus = node.id;
        this.ring.focus(node.id, { name: node.name, role: node.role });
        return { ok: true, id: node.id };
    }

    /**
     * Remove a handle and its subtree (the surface changed shape). The node
     * leaves BOTH lanes at once -- the tab order and the tool catalog are the
     * same set -- its handlers go with it, and a focus inside the removed
     * subtree moves to the nearest surviving ancestor. The ring records the
     * disappearance, so `wait_for({handle_absent})` resolves.
     *
     * Returns the number of handles dropped (0 when it was already gone).
     */
    remove(id) {
        const key = String(id);
        const node = this.tree.get(key);
        if (!node) return 0;
        const focusWasInside = this._focus === key || this._isDescendant(this._focus, key);
        // The doomed set is read from the tree BEFORE the prune: once a node is
        // gone its `parent` chain is gone with it, so `_isDescendant` can no
        // longer answer for it and every handler below the removed node leaked.
        const doomed = new Set();
        this.tree.walk((n) => doomed.add(n.id), key);
        const removed = this.tree.remove(key);
        if (!removed) return 0;
        for (const handle of doomed) this._handlers.delete(handle);
        // A parked approval for a handle that no longer exists must not linger:
        // deciding it could only reach a dead node.
        for (const [token, item] of [...this._approvals.entries()]) {
            if (doomed.has(item.handle)) this._approvals.delete(token);
        }
        if (focusWasInside) {
            const parent = node.parent && this.tree.has(node.parent) ? node.parent : this.tree.root;
            this.focus(parent);
        }
        this.ring.change(key, 'removed', true, { role: node.role, name: node.name });
        return removed;
    }

    /** True when `id` sits anywhere under `ancestor` (the removal cascade). */
    _isDescendant(id, ancestor) {
        let node = this.tree.get(id);
        while (node && node.parent) {
            if (node.parent === ancestor) return true;
            node = this.tree.get(node.parent);
        }
        return false;
    }

    /** The current focus handle. */
    get focusId() {
        return this._focus;
    }

    // ---- the approval gate (N35) ------------------------------------------

    /**
     * Record a pending approval. `act` parks one automatically when a handler
     * answers with `awaitingApproval(...)`; a host may also park one directly.
     */
    park(approval = {}) {
        const token = approval && approval.token != null ? String(approval.token).trim() : '';
        if (!token) return { ok: false, reason: 'an approval needs a token (N35)' };
        if (this._approvals.has(token)) {
            return { ok: false, reason: 'that approval is already pending: ' + token };
        }
        const item = {
            token,
            handle: approval.handle == null ? null : String(approval.handle),
            verb: approval.verb == null ? null : String(approval.verb),
            summary: approval.summary == null ? null : String(approval.summary),
        };
        this._approvals.set(token, item);
        // Parking is NOT the decision: a client waiting for `event: 'approval'`
        // must not be woken by the request that is still pending.
        this.ring.push('approval_parked', Object.assign({}, item));
        return { ok: true, token, approval: item };
    }

    /** The pending approvals (a watcher's queue; copies, never the store). */
    pending() {
        return [...this._approvals.values()].map((item) => Object.assign({}, item));
    }

    /** Register the host's decision resolver: `fn(detail) -> result`. */
    onApproval(fn) {
        this._onApproval = typeof fn === 'function' ? fn : null;
        return this;
    }

    /** Sign off a parked approval (the human lane's "yes"). */
    approve(token, opts = {}) {
        return this._decide(token, 'approve', opts);
    }

    /** Refuse a parked approval (the human lane's "no"). */
    reject(token, opts = {}) {
        return this._decide(token, 'reject', opts);
    }

    _decide(token, decision, opts) {
        const key = String(token == null ? '' : token).trim();
        const item = this._approvals.get(key);
        if (!item) return { ok: false, reason: 'no such approval: ' + key };
        this._approvals.delete(key);
        const detail = {
            token: key,
            decision,
            by: opts.by == null ? '' : String(opts.by),
            handle: item.handle,
            verb: item.verb,
            // What the human is deciding about travels with the decision, so a
            // live region (or a log) can announce it without a second lookup.
            summary: item.summary,
        };
        if (decision === 'reject' && opts.reason != null) detail.reason = String(opts.reason);
        // The ring keeps its own copy: the host's resolver must not be able to
        // rewrite history by mutating the object it was handed.
        this.ring.push('approval', Object.assign({}, detail));
        let result = null;
        if (this._onApproval) {
            try {
                result = this._onApproval(Object.assign({}, detail));
            } catch (e) {
                return Object.assign(
                    { ok: false, reason: 'the approval handler threw: ' + (e && e.message ? e.message : String(e)) },
                    detail,
                );
            }
        }
        return Object.assign({ ok: true }, detail, { result: result === undefined ? null : result });
    }

    // ---- summary ----------------------------------------------------------

    /** A tiny human-readable summary of the surface (used in observe). */
    summary() {
        return summaryOf(this.tree.list(), this._focus);
    }

    close() {
        this._closed = true;
        this._handlers.clear();
    }
}

/**
 * Does a snapshot satisfy a shallow expectation object? Shared by
 * `Bridge.waitFor` and the embedded binding's client-side `waitFor`, so both
 * read a predicate the same way (a function, or a shallow field match).
 */
export function matchesSnapshot(snap, expected) {
    // A REFUSAL is not a state. `observe()` answers `{ok:false, reason}` when
    // the door is down (no driver, no tree, a dead hook), and such a snapshot
    // has no fields at all -- so a shallow match against `{in_world:false}`
    // succeeded on `undefined === false`, and `waitFor` resolved `ok:true`
    // while the game was not even running. A refusal MUST NOT satisfy any
    // predicate (N3: resolve honestly, never falsely). The core vocabulary
    // (N34) lives in predicates.mjs; this keeps the shallow form's export.
    return evaluatePredicate(snap, expected || {});
}

function _msg(e) {
    return e && e.message ? e.message : String(e);
}

/** A summary of an already-walked node list (one pass, no second traversal). */
function summaryOf(nodes, focus) {
    let actionable = 0;
    let live = 0;
    for (const n of nodes) {
        if (!n.disabled && n.actions.length) actionable += 1;
        if (n.role === ROLES.STATUS || n.role === ROLES.LOG || n.role === ROLES.ALERT) live += 1;
    }
    return { nodes: nodes.length, actionable, live, focus };
}

/**
 * A copy of one node for a snapshot. Written as a LITERAL on purpose: a copy
 * built with `Object.assign({}, node)` costs ~6x more on a 20k-node surface
 * (11 ms vs 1.9 ms per poll) because every copy inherits a megamorphic shape.
 */
function snapshotNode(n) {
    return {
        id: n.id,
        role: n.role,
        name: n.name,
        value: n.value,
        description: n.description,
        actions: n.actions.slice(),
        disabled: n.disabled,
        checked: n.checked,
        selected: n.selected,
        expanded: n.expanded,
        min: n.min,
        max: n.max,
        level: n.level,
        parent: n.parent,
        children: n.children.slice(),
        meta: Object.assign({}, n.meta),
    };
}
