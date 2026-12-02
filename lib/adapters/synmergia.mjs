/**
 * gamestruct adapter — Synmergia (the world / the door).
 *
 * Synmergia is a Godot MMORPG with an agent door
 * (`game/core/services/agent_door.gd` + `agent_driver.gd`). This adapter maps
 * the door's REAL `observe()` snapshot onto a gamestruct Tree and registers
 * handlers that forward to the door's own verbs. It is the reference "world"
 * adapter: a game does not adopt gamestruct by rewriting itself -- it writes
 * ONE function that maps its own state to a Tree, and the two lanes fall out.
 *
 * The snapshot shape is the door's, verbatim:
 *   {
 *     ok, frame, enabled, scene, in_world,
 *     player:  { id, name, position:{x,y,z}, health, max_health, is_dead,
 *                level?, mana?, stamina?, is_sprinting?, char_class?, species? } | null,
 *     target:  { id, name } | null,
 *     party:   { party_id, leader_id, members:[...] } | null,
 *     actions: [{ id, kind, action, detail, disabled, verbs? }],  // the actionable list
 *                                                       // `verbs` = what the handle
 *                                                       // accepts; absent = derive
 *     events:  [{ t, frame, event, data }],
 *   }
 *
 * THE HANDLE LAW: `actions[].id` is already a stable handle the door
 * understands (`ui:<root-relative-path>` for Controls, `world:<entity_id>`
 * for world entities). This adapter reuses it as the node id UNCHANGED, so
 * `act(handle)` forwards the exact string the door's `activate_by_id` matches.
 * Never re-slug a door handle -- the door resolves it, not us.
 *
 * Zero dependencies.
 */

import { Bridge } from '../bridge.mjs';
import { ROLES, ACTIONS } from '../roles.mjs';
import { GODOT_KINDS, GODOT_SETTABLE, godotRole } from '../presets/godot.mjs';

/**
 * door `kind` (engine class or "entity") -> gamestruct role. The table lives
 * in the Godot preset (`lib/presets/godot.mjs`) so every Godot world shares
 * ONE mapping; this export is kept for adopters that import it by name.
 */
export const KIND_ROLES = GODOT_KINDS;

/** Roles whose value an agent can WRITE (the door's set_value verb). */
const SETTABLE_ROLES = new Set(GODOT_SETTABLE);

/** A door `kind` string -> a gamestruct role (unknown kinds are buttons). */
function roleForKind(kind) {
    return godotRole(kind);
}

/** The verbs a role accepts: a settable control writes, everything else activates. */
function actionsForRole(role) {
    return [SETTABLE_ROLES.has(role) ? ACTIONS.SET_VALUE : ACTIONS.ACTIVATE];
}

/**
 * The verbs a door action DECLARES (`verbs`, the door's own contract), else the
 * role-derived set for a door that predates the field. The declaration wins: the
 * door knows what its handle accepts, the class name only suggests it.
 */
function actionsForAction(action, role) {
    const declared = Array.isArray(action.verbs)
        ? action.verbs.filter((v) => typeof v === 'string' && v.length > 0)
        : [];
    return declared.length ? declared : actionsForRole(role);
}

/**
 * Normalize a Synmergia door `observe()` snapshot into the SPEC node shape, for
 * a REMOTE client. The door serves its OWN snapshot (player / target / actions
 * / party / events), not a serialized tree, so this folds it through the SAME
 * population path the local bridge build uses -- the whole world, not just the
 * actionable bar. A brain driving the door over the wire therefore sees exactly
 * the nodes a human sees in-process: health, target, party and log included.
 * A second copy of that fold is how the two transports drift.
 *
 * @param {object} snapshot  a door `observe()` result
 * @returns {Array<object>}  SPEC-shaped nodes (possibly empty)
 */
export function doorNodes(snapshot) {
    if (!snapshot || typeof snapshot !== 'object') return [];
    const bridge = new Bridge({ name: 'synmergia' });
    _populate(bridge, snapshot, async () => ({ ok: true, dry: true }));
    return bridge.tree.list();
}

/**
 * @param {object} snapshot  a Synmergia door `observe()` result (tolerant: a
 *   partial world still renders).
 * @param {object} [opts]
 * @param {(verb:string, args:object)=>Promise<any>} [opts.send]  the door call.
 *   `send('act', { id })` is the shape the door's /act route expects.
 * @param {(opts:object)=>Promise<any>} [opts.see]  the door's `see` capture.
 *   When given, the bridge gains eyes (`bridge.see()` -> the door's /see), so
 *   the agent lane advertises the `see` tool and the human lane can render a
 *   frame. Omit it and the surface is honestly blind.
 * @param {string} [opts.surface]
 */
export function buildBridge(snapshot, opts = {}) {
    const snap = snapshot || {};
    const send = typeof opts.send === 'function' ? opts.send : async () => ({ ok: true, dry: true });
    const bridge = new Bridge({
        name: opts.surface || snap.scene || 'synmergia',
        meta: { source: 'synmergia', frame: snap.frame || 0, in_world: snap.in_world === true },
        // THE EYES: forward a capture to the door's own `see` verb. The door
        // returns a descriptor ({ ok, path, url, bytes, width, height }); the
        // pixels never cross the wire, so the bridge stays small.
        see: typeof opts.see === 'function' ? (o) => opts.see('see', o) : null,
    });
    _populate(bridge, snap, send);
    return bridge;
}

/**
 * Fold a door snapshot into an existing Bridge's tree + handlers. THE ONE
 * population path: `buildBridge` (in-process) and `doorNodes` (over the wire)
 * both call it, so the two transports cannot describe different worlds.
 */
function _populate(bridge, snap, send) {
    const root = bridge.tree.root;

    // --- the player: a group with live stat rows ---------------------------
    const p = snap.player;
    if (p) {
        const rows = [{
            id: 'world:player:hp',
            role: ROLES.PROGRESSBAR,
            name: 'Health',
            value: p.health != null ? p.health : null,
            max: p.max_health != null ? p.max_health : null,
        }];
        if (p.level != null) rows.push({ id: 'world:player:level', role: ROLES.TEXT, name: 'Level', value: p.level });
        if (p.mana != null) rows.push({ id: 'world:player:mana', role: ROLES.TEXT, name: 'Mana', value: p.mana });
        if (p.stamina != null) rows.push({ id: 'world:player:stamina', role: ROLES.TEXT, name: 'Stamina', value: p.stamina });
        if (p.is_dead === true) rows.push({ id: 'world:player:dead', role: ROLES.STATUS, name: 'You are dead', value: 'dead' });
        bridge.tree.add(root, {
            id: 'world:player',
            role: ROLES.GROUP,
            name: p.name || 'You',
            description: p.char_class ? String(p.char_class) : '',
            children: rows,
        });
    }

    // --- the current target: read-only status ------------------------------
    if (snap.target && snap.target.id) {
        bridge.tree.add(root, {
            id: 'world:target',
            role: ROLES.STATUS,
            name: 'Target',
            value: snap.target.name || snap.target.id,
            meta: { target_id: snap.target.id },
        });
    }

    // --- the actionable list: the door's handles, unchanged ----------------
    if (Array.isArray(snap.actions) && snap.actions.length) {
        const barId = 'world:actions';
        bridge.tree.add(root, { id: barId, role: ROLES.GROUP, name: 'Actions' });
        for (const a of snap.actions) {
            const handle = a.id == null ? '' : String(a.id);
            if (!handle) continue;
            if (bridge.tree.has(handle)) continue; // never double-add a handle
            // The door DECLARES the verbs each handle accepts (`verbs`); a door
            // that predates the field gets the role-derived set. Either way the
            // affordance is wired exactly as declared (N9), never guessed from a
            // class name.
            const role = roleForKind(a.kind);
            const actions = actionsForAction(a, role);
            bridge.tree.add(barId, {
                id: handle,
                role,
                // No invented name: an action with no label stays unnamed and
                // the audit flags it (the same rule the rows fold follows).
                name: a.action ? String(a.action) : '',
                description: a.detail ? String(a.detail) : '',
                disabled: a.disabled === true,
                actions,
                meta: { kind: a.kind || '' },
            });
            // Wire exactly the verbs the node declares (N9): an undeclared
            // verb's handler would only be refused by act().
            const handlers = {};
            for (const verb of actions) {
                handlers[verb] = verb === ACTIONS.SET_VALUE
                    ? (v) => send('act', { id: handle, verb, value: v })
                    : () => send('act', { id: handle });
            }
            bridge.on(handle, handlers);
        }
    }

    // --- the party: a read-only list (the human's team; the agent's peers) --
    const party = snap.party;
    if (party && Array.isArray(party.members) && party.members.length) {
        const partyId = 'world:party';
        bridge.tree.add(root, { id: partyId, role: ROLES.LIST, name: 'Party' });
        party.members.forEach((m, i) => {
            const id = typeof m === 'object' ? (m.id || m.entity_id || i) : m;
            const name = typeof m === 'object' ? (m.name || m.display_name || String(id)) : String(m);
            bridge.tree.add(partyId, {
                id: 'world:party:' + id,
                role: ROLES.LISTITEM,
                name,
                description: typeof m === 'object' && m.role ? String(m.role) : '',
                actions: [],
            });
        });
    }

    // --- the event ring: the live region (announcements) -------------------
    const logId = 'world:log';
    bridge.tree.add(root, { id: logId, role: ROLES.LOG, name: 'Events', value: '' });
    if (Array.isArray(snap.events)) {
        for (const line of snap.events.slice(-20)) {
            const text = _eventText(line);
            if (text) bridge.ring.announce(text, { source: 'world' });
        }
    }
}

/**
 * Feed new events (or plain log lines) into an existing bridge's ring. Accepts
 * the door's event records (`{event, data}`), plain strings, or `{text}`.
 * Returns the number of lines announced.
 */
export function pushLog(bridge, lines) {
    if (!Array.isArray(lines)) return 0;
    let n = 0;
    for (const line of lines) {
        const text = _eventText(line);
        if (text) { bridge.ring.announce(text, { source: 'world' }); n += 1; }
    }
    return n;
}

/** A door event record -> a human-readable line. */
function _eventText(line) {
    if (line == null) return '';
    if (typeof line === 'string') return line;
    if (typeof line.text === 'string') return line.text;
    if (typeof line.event === 'string') {
        const d = line.data && typeof line.data === 'object' ? line.data : {};
        const bits = Object.keys(d).map((k) => k + '=' + _short(d[k])).join(' ');
        return line.event + (bits ? ' (' + bits + ')' : '');
    }
    return '';
}

function _short(v) {
    if (v == null) return '';
    if (typeof v === 'object') {
        try {
            return JSON.stringify(v);
        } catch {
            // A door that puts a circular object in an event must not crash the
            // adapter that folds it.
            return '[unserializable]';
        }
    }
    return String(v);
}

export { ROLES, ACTIONS };
