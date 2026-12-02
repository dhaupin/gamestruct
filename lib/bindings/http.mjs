/**
 * gamestruct — the HTTP binding.
 *
 * Maps the four primitives onto plain HTTP routes so ANY runtime can be a
 * door (a game server, a browser tab, a CI stub). The binding is transport
 * only: it never invents state, it forwards to the Bridge.
 *
 *   GET  /observe                  -> observe()
 *   POST /act       {id,verb,value}-> act(id, verb, value)
 *   POST /wait_for  {predicate,timeoutMs} -> waitFor(...)
 *   GET  /events?since=N           -> events(N)
 *   GET|POST /see   {label?,full?} -> see(...)  (the eyes; 404 when blind)
 *   GET  /health                   -> liveness + `canSee` (N29)
 *
 * `handle(req, res)` is runtime-agnostic: it takes a minimal request shape
 * `{ method, url, headers, body }` and returns `{ status, headers, body }`.
 * A host wires it to node:http, a Worker, or a test harness. Auth is the
 * host's job; this module only reads an optional bearer token if asked.
 *
 * Zero dependencies.
 */

export const ROUTES = Object.freeze(['/observe', '/act', '/wait_for', '/events', '/see', '/health']);

/** The largest request body the binding will parse (a door is not a file
 *  upload); a bigger body is refused by name, never buffered. */
export const MAX_BODY = 1024 * 1024;

/** The longest `wait_for` the binding will hold open. A wire client cannot
 *  pin a door's event loop for a year, and every tick re-serializes the tree. */
export const MAX_WAIT_MS = 60000;

/**
 * Build a request handler over a Bridge.
 * @param {Bridge} bridge
 * @param {object} [opts]
 * @param {string} [opts.token]   when set, every request must carry it
 * @param {string} [opts.prefix]  a route prefix (e.g. '/game')
 */
export function createHandler(bridge, opts = {}) {
    const prefix = (opts.prefix || '').replace(/\/$/, '');
    const token = opts.token || '';

    return async function handle(req) {
        const method = String(req.method || 'GET').toUpperCase();
        const url = String(req.url || '/');
        const path = url.split('?')[0].slice(prefix.length) || '/';
        const query = parseQuery(url);

        if (path === '/health') {
            return json(200, { ok: true, surface: bridge.name, frame: bridge.ring.frame, canSee: bridge.canSee });
        }

        if (token && !authorized(req, token)) {
            return json(401, { ok: false, reason: 'unauthorized' });
        }

        if (typeof req.body === 'string' && req.body.length > MAX_BODY) {
            return json(413, { ok: false, reason: 'the request body exceeds ' + MAX_BODY + ' bytes' });
        }

        try {
            if (method === 'GET' && path === '/observe') {
                return json(200, bridge.observe());
            }
            if (method === 'GET' && path === '/events') {
                const since = query.since === undefined ? -1 : Number(query.since);
                return json(200, bridge.events(since));
            }
            if (method === 'POST' && path === '/act') {
                const body = bodyOf(req);
                if (!body || !body.id) return json(400, { ok: false, reason: 'act requires an id' });
                // Awaited: a host's act may be async (a door forwarding to
                // another door). The status is decided by the SETTLED result.
                const res = await bridge.act(body.id, body.verb, body.value);
                return json(res.ok ? 200 : 409, res);
            }
            if (method === 'POST' && path === '/wait_for') {
                const body = bodyOf(req);
                const timeout = body && body.timeoutMs !== undefined ? body.timeoutMs : 5000;
                const predicate = body && body.predicate;
                // A predicate that crosses a wire is DATA (N28). An absent one
                // is a client bug (a dropped function), not "wait for
                // anything": matching it would resolve ok:true at once (N3).
                if (!predicate || typeof predicate !== 'object' || Array.isArray(predicate)) {
                    return json(400, { ok: false, reason: 'wait_for requires a predicate object' });
                }
                if (Number(timeout) > MAX_WAIT_MS) {
                    return json(400, {
                        ok: false,
                        reason: 'a wire wait_for may not exceed ' + MAX_WAIT_MS + ' ms (poll observe for a longer wait)',
                    });
                }
                const res = await bridge.waitFor(predicate, timeout);
                return json(res.ok ? 200 : 408, res);
            }
            if ((method === 'GET' || method === 'POST') && path === '/see') {
                const body = bodyOf(req) || query;
                // A query string carries TEXT: `?full=false` arrived as the
                // string "false", which is truthy, so a client asking for the
                // current view got the whole surface. Parse it as a boolean.
                const opts = { label: body.label };
                if (Object.prototype.hasOwnProperty.call(body, 'full')) opts.full = _bool(body.full);
                const res = await bridge.see(opts);
                if (!res.ok && /no eyes/.test(res.reason || '')) return json(404, res);
                return json(res.ok ? 200 : 502, res);
            }
            return json(404, { ok: false, reason: 'no such route: ' + path });
        } catch (e) {
            return json(500, { ok: false, reason: 'door error: ' + (e && e.message ? e.message : String(e)) });
        }
    };
}

function authorized(req, token) {
    const headers = req.headers || {};
    const raw = headers.authorization || headers.Authorization || headers['x-api-key'] || '';
    const bearer = String(raw).replace(/^Bearer\s+/i, '').trim();
    return _timingSafeEqual(bearer, String(token));
}

/** `"true"`, `"1"`, `"on"`, `true` -> true; anything else -> false. */
function _bool(v) {
    return v === true || v === 1 || /^(?:true|1|on|yes)$/i.test(String(v).trim());
}

/**
 * Compare two secrets without leaking WHERE they differ. A byte-at-a-time `===`
 * on a token lets a caller recover it by timing; the length is not hidden (it
 * cannot be, over HTTP) but the content is.
 */
function _timingSafeEqual(a, b) {
    if (a.length !== b.length) return false;
    let diff = 0;
    for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return diff === 0;
}

function bodyOf(req) {
    if (req.body && typeof req.body === 'object') return req.body;
    if (typeof req.body === 'string' && req.body.trim()) {
        try { return JSON.parse(req.body); } catch { return null; }
    }
    return null;
}

function parseQuery(url) {
    const q = {};
    const idx = url.indexOf('?');
    if (idx < 0) return q;
    for (const pair of url.slice(idx + 1).split('&')) {
        if (!pair) continue;
        const eq = pair.indexOf('=');
        const k = _decodePart(eq < 0 ? pair : pair.slice(0, eq));
        const v = eq < 0 ? '' : _decodePart(pair.slice(eq + 1));
        if (k) q[k] = v;
    }
    return q;
}

/** A malformed `%` escape is a bad query, not a crash (`decodeURIComponent`
 *  throws a URIError, which used to take the whole route down). */
function _decodePart(text) {
    try {
        return decodeURIComponent(text);
    } catch {
        return text;
    }
}

function json(status, body) {
    // A handler may return a value no serializer can carry (a circular object,
    // a BigInt). The host stringifies this result; letting it throw there
    // leaves the request open with no response. Refuse HERE, by name.
    try {
        JSON.stringify(body);
    } catch (e) {
        return {
            status: 500,
            headers: { 'content-type': 'application/json' },
            body: { ok: false, reason: 'the result is not JSON-serializable: ' + (e && e.message ? e.message : String(e)) },
        };
    }
    return {
        status,
        headers: { 'content-type': 'application/json' },
        body,
    };
}
