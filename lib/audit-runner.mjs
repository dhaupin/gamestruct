/**
 * gamestruct — the audit runner: the human lane's gate, over a wire.
 *
 * `human.audit` is the law, and it already runs in-process. This module is the
 * runner a CI author calls against a RUNNING door (HTTP) or an embedded
 * facade, with the SAME law and no second checker:
 *
 *   const { exitCode, report } = await runAudit({ door: 'http://127.0.0.1:3789' })
 *
 * Exit codes are the contract: 0 clean, 1 audit failures, 2 unreachable or no
 * surface. A broken connection is never mistaken for a passing audit.
 *
 * Zero dependencies.
 */

import { DoorClient } from './adapters/vant.mjs';
import { auditNodes } from './profiles/human.mjs';
import { rowsToNodes } from './surface.mjs';

export const EXIT_CLEAN = 0;
export const EXIT_FAIL = 1;
export const EXIT_UNREACHABLE = 2;

/**
 * Audit one surface.
 *
 * @param {object} opts
 * @param {string} [opts.door]        an HTTP door url
 * @param {string} [opts.token]       bearer token the door requires
 * @param {object} [opts.embedded]    an embedded facade
 * @param {object} [opts.bridge]      an in-process bridge
 * @param {object} [opts.client]      a DoorClient (overrides the above)
 * @param {Function} [opts.mapNodes]  fold a world door's own snapshot
 * @param {object} [opts.waitFor]     a field-match predicate to settle first
 * @param {number} [opts.timeoutMs]   the settle timeout
 * @param {Array} [opts.allowDuplicates] exact [handleA, handleB] pairs
 * @returns {Promise<{ exitCode:number, report:object }>}
 */
export async function runAudit(opts = {}) {
    let client = opts.client || null;
    let transport = opts.transport || null;

    if (!client) {
        if (opts.bridge) {
            client = new DoorClient({ bridge: opts.bridge });
            transport = 'in-process';
        } else if (opts.embedded) {
            client = new DoorClient({ embedded: opts.embedded });
            transport = 'embedded';
        } else if (opts.door) {
            client = new DoorClient({ url: opts.door, token: opts.token, mapNodes: opts.mapNodes });
            transport = 'http';
        } else {
            return unreachable(transport, 'no surface: pass a door url, an embedded facade, or a bridge');
        }
    }
    transport = transport || (client.bridge ? 'in-process' : client.embedded ? 'embedded' : 'http');

    let snap;
    try {
        snap = await client.observe();
    } catch (err) {
        return unreachable(transport, 'observe threw: ' + (err && err.message ? err.message : String(err)));
    }
    if (!snap || snap.ok === false) {
        return unreachable(transport, (snap && snap.reason) || 'observe returned no snapshot');
    }

    if (opts.waitFor) {
        let settled;
        try {
            settled = await client.waitFor(opts.waitFor, opts.timeoutMs || 5000);
        } catch (err) {
            return unreachable(transport, 'wait_for threw: ' + (err && err.message ? err.message : String(err)));
        }
        if (!settled || settled.ok !== true) {
            return unreachable(transport, 'the surface did not settle: ' + ((settled && settled.reason) || 'wait_for failed'));
        }
        snap = await client.observe();
        if (!snap || snap.ok === false) {
            return unreachable(transport, 'observe returned no snapshot after settling');
        }
    }

    // Three ways a door describes its surface, in the order of explicitness:
    // SPEC nodes, the host's own fold of its snapshot, and (since v1.5) the
    // flat `rows` the surface fold turns into nodes. The audit is the a11y
    // gate, and `rows` is the ONLY description that carries the static labels
    // and live regions, so refusing it was refusing the better half.
    const map = opts.mapNodes || client.mapNodes;
    let nodes = Array.isArray(snap.nodes)
        ? snap.nodes
        : (typeof map === 'function' ? map(snap) : null);
    if (!Array.isArray(nodes) && Array.isArray(snap.rows)) {
        nodes = rowsToNodes(snap.rows, { name: snap.surface || snap.name || 'surface' });
    }
    if (!Array.isArray(nodes)) {
        return unreachable(transport, 'observe served no nodes and no rows (a world door needs a mapNodes fold)');
    }

    const result = auditNodes(nodes, { allowDuplicates: opts.allowDuplicates });
    return {
        exitCode: result.ok ? EXIT_CLEAN : EXIT_FAIL,
        report: {
            ok: result.ok,
            transport,
            surface: snap.surface || snap.name || (client.bridge && client.bridge.name) || null,
            canSee: snap.canSee === true,
            nodes: nodes.length,
            problems: result.problems,
        },
    };
}

function unreachable(transport, reason) {
    return {
        exitCode: EXIT_UNREACHABLE,
        report: { ok: false, transport: transport || null, reason, problems: [] },
    };
}
