/**
 * gamestruct — the approval gate (SPEC N35).
 *
 * A consequential act (spend, trade, destroy, publish, post) should not run
 * until a human signs off. That is general; today it is world law with no
 * shared vocabulary, so a brain must know a world-specific route to respect
 * it. This module is the shape:
 *
 *   // the host's handler refuses, and the bridge records the pending item
 *   bridge.act('ui:trade')   ->  { ok:false, reason:'awaiting approval',
 *                                  approval:{ token:'a1', handle, verb, summary } }
 *
 *   bridge.pending()         ->  [{ token:'a1', handle, verb, summary }]
 *   bridge.approve('a1', { by:'cairn' })  ->  { ok:true, decision:'approve', result }
 *   bridge.reject('a1', { by:'cairn', reason:'no' })
 *
 * A decision lands on the ring as an `approval` event, so both lanes observe
 * it: the human lane's live region announces it, the agent lane's cursor reads
 * it, and `wait_for({ event:'approval' })` resolves on it (N34). Parking is a
 * DIFFERENT event (`approval_parked`), so a client waiting for the decision is
 * not woken by the request.
 *
 * The world decides WHICH verbs are gated; this module only carries the shape.
 *
 * Zero dependencies.
 */

/** The refusal reason a gated act answers with (N35). */
export const AWAITING_APPROVAL = 'awaiting approval';

/**
 * Build the refusal a gated act answers with. A token is REQUIRED: without
 * one the human cannot approve anything, so a missing token is itself a
 * refusal, never a gate.
 *
 * @param {object} approval
 * @param {string} approval.token     the handle the human signs off on
 * @param {string} [approval.verb]    the verb that was parked
 * @param {string} [approval.handle]  the node it was parked on
 * @param {string} [approval.summary] one line a human reads before deciding
 */
export function awaitingApproval(approval = {}) {
    const token = approval.token == null ? '' : String(approval.token).trim();
    if (!token) {
        return { ok: false, reason: 'an approval refusal needs a token (N35)' };
    }
    return {
        ok: false,
        reason: AWAITING_APPROVAL,
        approval: {
            token,
            verb: approval.verb == null ? null : String(approval.verb),
            handle: approval.handle == null ? null : String(approval.handle),
            summary: approval.summary == null ? null : String(approval.summary),
        },
    };
}

/** True when a result is an approval refusal. */
export function isAwaitingApproval(res) {
    return !!res && res.ok === false && res.reason === AWAITING_APPROVAL;
}
