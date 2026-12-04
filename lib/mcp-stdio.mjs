/**
 * gamestruct — the MCP stdio bridge (a door, over the wire, on stdin/stdout).
 *
 * A world's door already speaks the four primitives over HTTP. An MCP client
 * speaks JSON-RPC over stdio. Somebody has to join them, and until now that
 * somebody was every host: a Node sidecar that observes the door, folds the
 * snapshot, builds a bridge, and wraps it. This module is that sidecar, once.
 *
 *   gamestruct mcp --door http://127.0.0.1:3789 [--map-nodes <module>]
 *
 * The semantics are not new: every call delegates to the SAME
 * `bindings/mcp.mjs` handler over a bridge built from a fresh snapshot, so a
 * remote client sees exactly what an in-process client sees (N33). The one
 * method that cannot ride a fresh bridge is `events` -- the door owns the ring,
 * so it is forwarded verbatim.
 *
 * Messages are newline-delimited JSON (the MCP stdio framing): one JSON-RPC
 * object per line, no embedded newlines. A malformed line answers a JSON-RPC
 * parse error and the stream continues; a dead door answers a named error per
 * call, never a throw.
 *
 * Zero dependencies.
 */

import { DoorClient } from './adapters/vant.mjs';
import { createHandler as localHandler, PROTOCOL_VERSION } from './bindings/mcp.mjs';
import { bridgeFromNodes, surfaceNodes } from './surface.mjs';
import { predicateKeys } from './predicates.mjs';
import { VERSION } from './version.mjs';

/**
 * Build a JSON-RPC handler over a REMOTE door. Each call rebuilds the bridge
 * from the door's current snapshot, so a client never acts on a stale tree.
 *
 * @param {DoorClient} client
 * @param {object} [opts]
 * @param {string} [opts.name]     server name (defaults to `gamestruct:door`)
 * @param {string} [opts.version]  server version
 */
export function createRemoteHandler(client, opts = {}) {
    const serverName = opts.name || 'gamestruct:door';
    const serverVersion = opts.version || VERSION;

    return async function handle(message) {
        const id = message && message.id !== undefined ? message.id : null;
        const method = message && message.method;
        const params = (message && message.params) || {};

        if (method === 'initialize') {
            return ok(id, {
                protocolVersion: PROTOCOL_VERSION,
                capabilities: { tools: { listChanged: false } },
                serverInfo: { name: serverName, version: serverVersion },
            });
        }

        // The door owns the event ring; a fresh bridge would have an empty one.
        if (method === 'events') {
            try {
                const res = await client.events(params.since === undefined ? -1 : params.since);
                return res && res.ok === false ? err(id, -32000, res.reason || 'events failed') : ok(id, res);
            } catch (e) {
                return err(id, -32000, 'unreachable: ' + _msg(e));
            }
        }

        const built = await liveBridge(client, opts);
        if (built.ok === false) return err(id, -32000, built.reason);
        return localHandler(built.bridge, { name: serverName, version: serverVersion })(message);
    };
}

/**
 * Build a bridge from the door's CURRENT snapshot. A world door that serves its
 * own shape supplies `client.mapNodes` (the adapter's `doorNodes`); a door that
 * serves SPEC `nodes` needs nothing.
 *
 * @returns {Promise<{ok:true, bridge:Bridge, snapshot:object}|{ok:false, reason:string}>}
 */
export async function liveBridge(client, opts = {}) {
    let snap;
    try {
        snap = await client.observe();
    } catch (e) {
        return { ok: false, reason: 'unreachable: ' + _msg(e) };
    }
    if (!snap || typeof snap !== 'object' || snap.ok === false) {
        return { ok: false, reason: (snap && snap.reason) || 'the door refused observe' };
    }
    let nodes;
    try {
        nodes = surfaceNodes(snap, client.mapNodes);
    } catch (e) {
        // A world adapter that trips on an unexpected snapshot must not kill
        // the stdio server; the call answers a named error and the stream
        // continues (N33).
        return { ok: false, reason: 'the node mapper threw: ' + _msg(e) };
    }
    if (!Array.isArray(nodes)) {
        return { ok: false, reason: 'the door served no nodes and no rows (pass --map-nodes for a world door)' };
    }
    const canSee = client.canSee === null ? snap.canSee === true : client.canSee === true;
    let bridge;
    try {
        bridge = bridgeFromNodes(nodes, {
            name: opts.name || snap.surface || snap.scene || 'door',
            act: (id, verb, value) => client.act(id, verb, value),
            see: canSee ? (o) => client.see(o) : null,
        });
    } catch (e) {
        return { ok: false, reason: 'the door served an unusable node list: ' + _msg(e) };
    }
    // The DOOR's own scalar state travels with the rebuilt snapshot. A world
    // door evaluates its own predicates (`in_world`, `scene`) against fields
    // of its snapshot, and an MCP client polls `observe` to evaluate the same
    // predicates itself (N34: a shallow match reads the snapshot). A bridge
    // rebuilt from `nodes` alone would hide those fields, so the same poll
    // would answer differently over MCP than over the door's own HTTP. The
    // rebuilt snapshot wins for the standard keys.
    const own = bridge.observe.bind(bridge);
    bridge.observe = () => {
        const merged = {};
        for (const [k, v] of Object.entries(snap)) {
            if (v === null || typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') merged[k] = v;
        }
        const base = Object.assign(merged, own());
        base.predicates = predicateKeys(base);
        return base;
    };
    return { ok: true, bridge, snapshot: snap };
}

/**
 * Run the stdio loop: read newline-delimited JSON-RPC, answer on stdout.
 * Resolves when the input ends (a host closing the pipe is a clean exit).
 *
 * @param {object} opts
 * @param {DoorClient} opts.client
 * @param {AsyncIterable<Buffer|string>} [opts.input]   default: process.stdin
 * @param {NodeJS.WritableStream} [opts.output]         default: process.stdout
 * @returns {Promise<number>} the exit code (0)
 */
export async function runStdio(opts = {}) {
    const input = opts.input || process.stdin;
    const output = opts.output || process.stdout;
    const handle = createRemoteHandler(opts.client, opts);
    const write = (obj) => {
        let text;
        try {
            text = JSON.stringify(obj);
        } catch (e) {
            // A handler result no serializer can carry (a circular detail)
            // would otherwise throw here and kill the whole session.
            text = JSON.stringify({
                jsonrpc: '2.0',
                id: obj && obj.id !== undefined ? obj.id : null,
                error: { code: -32603, message: 'the result is not JSON-serializable: ' + _msg(e) },
            });
        }
        output.write(text + '\n');
    };

    let buf = '';
    // A line is not an unbounded buffer: a client (or a buggy host) that
    // streams megabytes without a newline used to grow this string until the
    // process died. Past the cap the line is refused BY NAME, dropped, and the
    // stream keeps working -- one bad message must not kill the session (N33).
    let skipping = false;
    for await (const chunk of input) {
        buf += String(chunk);
        let nl = buf.indexOf('\n');
        while (nl >= 0) {
            const line = buf.slice(0, nl).trim();
            buf = buf.slice(nl + 1);
            if (skipping) {
                skipping = false;
            } else if (line.length > MAX_LINE) {
                write({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'a message exceeds ' + MAX_LINE + ' bytes' } });
            } else if (line) {
                const answer = await _answer(handle, line);
                if (answer) write(answer);
            }
            nl = buf.indexOf('\n');
        }
        if (buf.length > MAX_LINE) {
            if (!skipping) {
                skipping = true;
                write({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'a message exceeds ' + MAX_LINE + ' bytes' } });
            }
            buf = '';
        }
    }
    if (!skipping && buf.trim()) {
        const answer = await _answer(handle, buf.trim());
        if (answer) write(answer);
    }
    return 0;
}

/** The longest single JSON-RPC message the stdio loop will buffer. */
export const MAX_LINE = 4 * 1024 * 1024;

async function _answer(handle, line) {
    let msg;
    try {
        msg = JSON.parse(line);
    } catch (e) {
        return { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } };
    }
    if (!msg || typeof msg !== 'object' || Array.isArray(msg)) {
        return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } };
    }
    // A NOTIFICATION (a method, no id) gets no response -- an MCP client sends
    // `notifications/initialized` after the handshake, and answering it with
    // `id: null` makes some clients treat it as a stray response.
    if (msg.id === undefined && msg.method !== undefined) return null;
    return handle(msg);
}

function ok(id, result) {
    return { jsonrpc: '2.0', id, result };
}

function err(id, code, message) {
    return { jsonrpc: '2.0', id, error: { code, message } };
}

function _msg(e) {
    return e && e.message ? e.message : String(e);
}
