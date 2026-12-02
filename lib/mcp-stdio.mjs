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
import { bridgeFromNodes } from './surface.mjs';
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
    const nodes = client.mapNodes ? client.mapNodes(snap) : snap.nodes;
    if (!Array.isArray(nodes)) {
        return { ok: false, reason: 'the door served no nodes (pass --map-nodes for a world door)' };
    }
    const canSee = client.canSee === null ? snap.canSee === true : client.canSee === true;
    const bridge = bridgeFromNodes(nodes, {
        name: opts.name || snap.surface || snap.scene || 'door',
        act: (id, verb, value) => client.act(id, verb, value),
        see: canSee ? (o) => client.see(o) : null,
    });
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
    const write = (obj) => output.write(JSON.stringify(obj) + '\n');

    let buf = '';
    for await (const chunk of input) {
        buf += String(chunk);
        let nl = buf.indexOf('\n');
        while (nl >= 0) {
            const line = buf.slice(0, nl).trim();
            buf = buf.slice(nl + 1);
            if (line) write(await _answer(handle, line));
            nl = buf.indexOf('\n');
        }
    }
    if (buf.trim()) write(await _answer(handle, buf.trim()));
    return 0;
}

async function _answer(handle, line) {
    let msg;
    try {
        msg = JSON.parse(line);
    } catch (e) {
        return { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } };
    }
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
