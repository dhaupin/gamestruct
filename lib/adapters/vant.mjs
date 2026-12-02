/**
 * gamestruct adapter — Vant (the brain / the client).
 *
 * Vant is an agent brain. This adapter is the CLIENT half of the lane: it
 * drives any gamestruct door -- an in-process Bridge, or a remote HTTP/MCP
 * endpoint -- through the four primitives, and exposes the two things a
 * brain needs to plan:
 *
 *   observe()   -> the snapshot
 *   catalog()   -> the MCP tool list (what can be done)
 *   act(handle, verb, value) -> do it
 *   find(role|name) -> locate a handle without hardcoding ids
 *
 * A multi-agent world (e.g. synmergia's agent-play lane) seats more than one
 * body behind one door. A `principal` names WHICH body a primitive drives:
 * absent or '' is the local seat (the human), a handle is that agent's body.
 * It rides the door's own wire (`?principal=` on /observe, a top-level
 * `principal` on /act) and is a REMOTE-only concern -- an in-process bridge
 * has one seat.
 *
 * The SAME adapter drives a local Bridge (tests, in-page) and a remote door
 * (a real game server). A brain never learns whether the world is local.
 *
 * Remote calls ride an INJECTABLE transport (SPEC N25): pass `fetch` in the
 * constructor to route every request through your own wall (SSRF/DNS-rebinding
 * refusal, circuit breaker); the default is the global fetch, so the reference
 * stays usable standalone. A refusal body (`{ ok:false, reason }`, HTTP
 * 409/408) crosses the wire as DATA (N26) -- the door's own reason is never
 * collapsed into a generic transport error.
 *
 * Zero dependencies (uses global fetch when a url is given).
 */

/** The largest response body a client will buffer from a door. */
export const MAX_RESPONSE = 8 * 1024 * 1024;

export class DoorClient {
    /**
     * @param {object} target
     * @param {object} [target.bridge]  an in-process Bridge (local door)
     * @param {string} [target.url]     a remote door base URL
     * @param {string} [target.token]   bearer token for a remote door
     * @param {string} [target.prefix]  route prefix
     * @param {function} [target.fetch] a transport wall (a fetch-shaped fn);
     *   defaults to global fetch. A brain SHOULD inject its own walled fetch
     *   (SSRF/DNS-rebinding refusal, circuit breaker) -- a door URL is an
     *   operator-supplied address, and this is the process that must not open
     *   a raw socket to it.
     */
    constructor(target = {}) {
        this.bridge = target.bridge || null;
        // An EMBEDDED door (SPEC N27): a same-page/same-process surface behind
        // a language boundary that cannot marshal structured values. It arrives
        // as a facade from the embedded binding (JSON in, JSON published out),
        // never as a Bridge object -- there is no shared heap to hand one over.
        this.embedded = target.embedded || null;
        this.url = target.url ? String(target.url).replace(/\/$/, '') : null;
        this.token = target.token || '';
        this.prefix = (target.prefix || '').replace(/\/$/, '');
        // The transport wall. Global fetch is the honest default so the
        // reference stays usable standalone; a host supplies its own.
        // A bare `fetch` captured off the global and called later throws
        // "Illegal invocation" in a browser (it needs `this === window`);
        // Node never notices. Bind it.
        const defaultFetch = typeof fetch === 'function' ? fetch.bind(globalThis) : null;
        this._fetchImpl = typeof target.fetch === 'function' ? target.fetch : defaultFetch;
        // A world door may serve its own snapshot (a game's `observe()` is not a
        // serialized tree) -- `mapNodes(snapshot) -> nodes[]` folds it into the
        // SPEC node shape so the remote catalog can build. Omit it and the door
        // must serve `nodes` directly.
        this.mapNodes = typeof target.mapNodes === 'function' ? target.mapNodes : null;
        // Whether this door has eyes. `null` means "read it from the door's
        // observe() snapshot" (N29); an explicit boolean overrides it for a
        // world door whose snapshot predates the capability field.
        this.canSee = typeof target.canSee === 'boolean' ? target.canSee : null;
        // A door that accepts the connection and never answers would hang the
        // brain forever: fetch has no default timeout, so the client owns one.
        const budget = Number(target.timeoutMs);
        this.timeoutMs = Number.isFinite(budget) && budget > 0 ? budget : 30000;
        this._frame = -1;
        if (!this.bridge && !this.embedded && !this.url) {
            throw new Error('DoorClient: a bridge, an embedded facade, or a url is required');
        }
        if (!this.bridge && !this.embedded && typeof this._fetchImpl !== 'function') {
            throw new Error('DoorClient: a remote door needs a fetch (pass target.fetch)');
        }
    }

    get remote() {
        return !this.bridge && !this.embedded && !!this.url;
    }

    /** True when this client drives a same-page/same-process embedded door. */
    get inProcess() {
        return !!this.embedded;
    }

    async observe(opts = {}) {
        if (this.bridge) return this.bridge.observe();
        if (this.embedded) return this.embedded.observe();
        const principal = opts && opts.principal;
        const q = principal ? '?principal=' + encodeURIComponent(String(principal)) : '';
        return this._get('/observe' + q);
    }

    async act(id, verb, value, opts = {}) {
        if (this.bridge) return this.bridge.act(id, verb, value);
        if (this.embedded) return this.embedded.act(id, verb, value);
        const principal = opts && opts.principal;
        // The door folds a dictionary `value` into its args, so the principal
        // must ride TOP-LEVEL: folded into `value` it would be swallowed
        // whenever `value` is a scalar.
        const body = { id, verb, value };
        if (principal) body.principal = String(principal);
        return this._post('/act', body);
    }

    async waitFor(predicate, timeoutMs = 5000) {
        if (this.bridge) return this.bridge.waitFor(predicate, timeoutMs);
        if (this.embedded) return this.embedded.waitFor(predicate, timeoutMs);
        // A predicate that crosses a wire must be DATA (N28). A function
        // serializes to nothing, which the door would read as the empty
        // predicate {} and satisfy at once -- a false success on the one verb
        // an agent uses to WAIT (N3). Refuse honestly instead of sending it.
        if (typeof predicate === 'function') {
            return {
                ok: false,
                reason: 'a remote door cannot evaluate a function predicate; pass a field-match object',
            };
        }
        if (!predicate || typeof predicate !== 'object' || Array.isArray(predicate)) {
            return { ok: false, reason: 'wait_for requires a predicate object' };
        }
        // The door may hold the request for up to its own ceiling; the
        // transport budget must outlast the wait, or the client aborts a
        // perfectly good wait.
        const budget = Math.min(Number(timeoutMs) || 5000, 60000) + 5000;
        return this._post('/wait_for', { predicate, timeoutMs }, budget);
    }

    async events(sinceFrame) {
        const since = sinceFrame === undefined ? this._frame : sinceFrame;
        if (this.bridge) {
            const res = this.bridge.events(since);
            this._frame = res.frame;
            return res;
        }
        if (this.embedded) {
            const res = this.embedded.events(since);
            if (res && typeof res.frame === 'number') this._frame = res.frame;
            return res;
        }
        const res = await this._get('/events?since=' + encodeURIComponent(since));
        if (res && typeof res.frame === 'number') this._frame = res.frame;
        return res;
    }

    /**
     * see(opts) -> a visual capture of the surface (the eyes). Forwards to the
     * door's own `see`; a door with no eyes returns an honest refusal. The
     * result is a descriptor ({ ok, path?, url?, bytes?, width?, height? }) --
     * read the file with your own vision; the pixels never cross the wire.
     */
    async see(opts = {}) {
        if (this.bridge) return this.bridge.see(opts);
        if (this.embedded) return this.embedded.see(opts);
        return this._get('/see' + _query(opts));
    }

    /** The catalog of things this door can do (an MCP tools/list shape). */
    async catalog() {
        if (this.bridge) {
            const { toolCatalog } = await import('../profiles/agent.mjs');
            return { ok: true, tools: toolCatalog(this.bridge) };
        }
        if (this.embedded) {
            const { toolCatalog } = await import('../profiles/agent.mjs');
            const snap = this.embedded.observe();
            const nodes = this.mapNodes ? this.mapNodes(snap) : (snap && snap.nodes);
            if (!Array.isArray(nodes)) {
                return { ok: false, reason: (snap && snap.reason) || 'observe returned no nodes' };
            }
            return { ok: true, tools: toolCatalog(nodes, { canSee: this.embedded.canSee === true }) };
        }
        // Over the wire there is no bridge object -- only the snapshot from
        // observe(). Build the same catalog from the node list, and carry the
        // door's OWN eyes (N29): the snapshot says `canSee`, or the operator
        // supplied an explicit override for a world door whose snapshot has no
        // capability field. A door with no eyes advertises no see tool (N22).
        // A world door whose snapshot is NOT a serialized tree supplies a
        // `mapNodes` normalizer (see the synmergia adapter's `doorNodes`).
        const { toolCatalog } = await import('../profiles/agent.mjs');
        const snap = await this.observe();
        const nodes = this.mapNodes ? this.mapNodes(snap) : (snap && snap.nodes);
        if (!Array.isArray(nodes)) {
            return { ok: false, reason: (snap && snap.reason) || 'observe returned no nodes' };
        }
        const canSee = this.canSee === null ? (snap && snap.canSee === true) : this.canSee;
        return { ok: true, tools: toolCatalog(nodes, { canSee }) };
    }

    /** Locate a handle by role and/or name substring (never hardcode ids). */
    async find({ role, name } = {}) {
        const snap = await this.observe();
        // A world door serves its own snapshot (a flat `actions[]`), not a
        // serialized tree, so the SAME `mapNodes` normalizer `catalog()` uses
        // must fold it here -- else find() is blind on exactly the doors that
        // need it. An in-process bridge (or a tree-serving door) has `nodes`.
        const nodes = this.mapNodes ? this.mapNodes(snap) : (snap && snap.nodes);
        if (!Array.isArray(nodes)) return null;
        const needle = name ? String(name).toLowerCase() : null;
        return nodes.find((n) =>
            (!role || n.role === role) && (!needle || String(n.name).toLowerCase().includes(needle))) || null;
    }

    async _get(path) {
        return this._fetch('GET', path);
    }

    async _post(path, body, budgetMs) {
        return this._fetch('POST', path, body, budgetMs);
    }

    async _fetch(method, path, body, budgetMs) {
        const url = this.url + this.prefix + path;
        const headers = { 'content-type': 'application/json' };
        if (this.token) headers.authorization = 'Bearer ' + this.token;
        const ms = Number(budgetMs) > 0 ? Number(budgetMs) : this.timeoutMs;
        const init = {
            method,
            headers,
            body: body === undefined ? undefined : JSON.stringify(body),
        };
        // A host's own fetch wall may ignore `signal`; the default honors it.
        if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
            init.signal = AbortSignal.timeout(ms);
        }
        let res;
        try {
            res = await this._fetchImpl(url, init);
        } catch (e) {
            if (e && (e.name === 'TimeoutError' || e.name === 'AbortError')) {
                return { ok: false, reason: 'the door did not answer within ' + ms + ' ms' };
            }
            return { ok: false, reason: 'unreachable: ' + (e && e.message ? e.message : String(e)) };
        }
        // The response is bounded BEFORE it is parsed: `res.json()` buffers
        // whatever the door sends, so a door (or a hostile relay) that streams
        // a gigabyte could exhaust this process's memory on one poll.
        let parsed = null;
        if (typeof res.body === 'object' && res.body !== null && typeof res.body.getReader === 'function') {
            const text = await _readCapped(res);
            if (text === null) {
                return { ok: false, status: res.status, reason: 'the door answered more than ' + MAX_RESPONSE + ' bytes' };
            }
            try { parsed = JSON.parse(text); } catch { parsed = null; }
        } else if (typeof res.text === 'function') {
            const text = await res.text();
            if (text.length > MAX_RESPONSE) {
                return { ok: false, status: res.status, reason: 'the door answered more than ' + MAX_RESPONSE + ' bytes' };
            }
            try { parsed = JSON.parse(text); } catch { parsed = null; }
        } else {
            try { parsed = await res.json(); } catch { parsed = null; }
        }
        if (parsed === null) {
            // A 200 with no JSON is a broken door, not a snapshot: refusing
            // here keeps a brain from dereferencing null.
            return { ok: false, status: res.status, reason: 'the door returned no JSON (http ' + res.status + ')' };
        }
        if (!res.ok && parsed.ok === undefined) {
            return { ok: false, status: res.status, reason: 'http ' + res.status };
        }
        return parsed;
    }
}

/**
 * Read a fetch body up to MAX_RESPONSE bytes, cancelling the stream past it.
 * Returns null when the body is too large (the caller refuses by name).
 */
async function _readCapped(res) {
    const reader = res.body.getReader();
    const chunks = [];
    let total = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.length;
        if (total > MAX_RESPONSE) {
            try { await reader.cancel(); } catch (e) { /* the stream is already gone */ }
            return null;
        }
        chunks.push(value);
    }
    let size = 0;
    for (const c of chunks) size += c.length;
    const all = new Uint8Array(size);
    let at = 0;
    for (const c of chunks) {
        all.set(c, at);
        at += c.length;
    }
    return new TextDecoder().decode(all);
}

/**
 * Build a `?a=b&c=d` query string from an options object (empty when none).
 * Only string/number/boolean values are carried; undefined/null are dropped.
 */
function _query(opts) {
    const parts = [];
    for (const k of Object.keys(opts || {})) {
        const v = opts[k];
        if (v === undefined || v === null) continue;
        parts.push(encodeURIComponent(k) + '=' + encodeURIComponent(String(v)));
    }
    return parts.length ? '?' + parts.join('&') : '';
}

/**
 * One "leisure" move: pick the first affordance the door offers and do it
 * once. This is the play plug a brain uses when it has no objective -- it is
 * the SAME lane, used without a goal, never a second protocol.
 */
export async function pursueOne(client, opts = {}) {
    const snap = await client.observe();
    // A world door serves its own snapshot (a flat `actions[]`), not `nodes`;
    // fold it through the same normalizer `catalog()` and `find()` use, or the
    // leisure move is blind on exactly the doors that need it.
    const mapped = typeof client.mapNodes === 'function' ? client.mapNodes(snap) : null;
    const nodes = Array.isArray(mapped) ? mapped : (snap && Array.isArray(snap.nodes) ? snap.nodes : []);
    const candidates = nodes.filter((n) =>
        !n.disabled && Array.isArray(n.actions) && n.actions.length &&
        (!opts.role || n.role === opts.role) &&
        (!opts.not || !opts.not.includes(n.role)));
    if (!candidates.length) return { ok: false, reason: 'nothing to do here' };
    const pick = opts.pick === 'last' ? candidates[candidates.length - 1] : candidates[0];
    const verb = opts.verb || pick.actions[0];
    const res = await client.act(pick.id, verb, opts.value);
    return { ok: res.ok !== false, handle: pick.id, name: pick.name, verb, detail: res };
}
