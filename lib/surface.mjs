/**
 * gamestruct — the surface adapter (rows -> tree).
 *
 * A native UI toolkit cannot hand over a gamestruct Tree; it can hand over a
 * flat list of what it exposes. That is what every accessibility API gives a
 * host cheaply: one row per element, with a stable id, a role (or an engine
 * kind), a name, a value, and whether it is disabled.
 *
 * This module folds that list into the ONE tree, so a world writes ONE function
 * (its rows) and the human lane, the agent lane, the audit and the MCP catalog
 * fall out. It is the generic form of the Synmergia door adapter:
 *
 *   const bridge = buildSurface({
 *       rows: () => a11y.snapshotRows(),   // flat rows, stable handles
 *       act: (id, verb, value) => door.act(id, verb, value),
 *       see: (o) => door.see(o),
 *       roleMap: GODOT_KINDS,              // a preset, or your own table
 *   });
 *
 * THE HANDLE LAW holds: a row's `id` is reused as the node id UNCHANGED. The
 * hierarchy is derived from path-shaped handles (`ui:MainMenu/MenuButtons/Start`
 * nests under two groups) or from an explicit `parent`, so a world that already
 * names things by path gets its tree back without emitting one.
 *
 * Zero dependencies.
 */

import { Tree } from './tree.mjs';
import { Bridge } from './bridge.mjs';
import { ROLES, ACTIONS, isInteractiveRole, isLiveRole, defaultAction } from './roles.mjs';

/** Roles whose value a row can WRITE (the door's `set_value` verb). */
const SETTABLE_ROLES = new Set([ROLES.TEXTBOX, ROLES.SLIDER, ROLES.COMBOBOX, ROLES.CHECKBOX, ROLES.SWITCH]);

/**
 * Fold a flat row list into a Tree.
 *
 * A row is:
 *   { id, role?, kind?, name?/action?/label?, value?, description?/detail?,
 *     actions?, disabled?, live?, parent?, checked?, selected?, expanded?,
 *     min?, max?, level?, meta? }
 *
 * - `id` is required and is the stable handle (unchanged).
 * - `role` wins over `kind`; `kind` is looked up in `roleMap`; an unmapped kind
 *   is a BUTTON (an unknown operable control is still operable).
 * - An omitted `actions` is derived from the role; an explicit array (even
 *   empty) is honored verbatim.
 * - `live: true` promotes a non-live role to STATUS (it announces).
 * - The parent is `row.parent` when stated, else the path prefix of the id
 *   (`ns:a/b/c` -> `ns:a/b` -> `ns:a`), else the root. A missing ancestor is
 *   minted as an UNNAMED group carrying `meta.synthetic` + `meta.segment`:
 *   the contract does not invent speech from an identifier.
 *
 * A repeated id is skipped (first wins): a door can list the same handle twice,
 * and the tree must not refuse the whole surface for it.
 *
 * @param {Array<object>} rows
 * @param {object} [opts]  { roleMap, rootId, name, meta }
 * @returns {Tree}
 */
export function rowsToTree(rows, opts = {}) {
    const roleMap = opts.roleMap && typeof opts.roleMap === 'object' ? opts.roleMap : {};
    // `rows` may be the list or a thunk (`() => a11y.snapshotRows()`, the form
    // this module's own header documents). A thunk used to fall through
    // `Array.isArray` into an EMPTY surface: every node silently gone.
    const source = typeof rows === 'function' ? rows() : rows;
    const tree = new Tree({
        id: opts.rootId || 'root',
        role: ROLES.REGION,
        name: opts.name || 'surface',
        meta: opts.meta,
    });
    const list = Array.isArray(source) ? source : [];

    // Pass 1: index every REAL row first (first occurrence wins), so a minted
    // ancestor can never shadow a row that appears later in the list. Minting
    // on the fly lost the real row's role and name whenever a child was listed
    // before its parent -- silent, order-dependent data loss.
    const byId = new Map();
    for (const row of list) {
        if (!row || typeof row !== 'object') continue;
        const id = _rowId(row);
        if (!id || id === tree.root || byId.has(id)) continue;
        byId.set(id, row);
    }

    // Pass 2: add each row (and any ancestor it needs) in dependency order.
    // `adding` breaks a parent CYCLE by attaching the cycle's entry to the
    // root: a cycle used to leave both nodes unreachable from the root, so the
    // tree silently lost them.
    const adding = new Set();
    const addRow = (id) => {
        if (tree.has(id)) return id;
        if (adding.has(id)) return tree.root;
        adding.add(id);
        const row = byId.get(id);
        let parentId;
        if (!row) {
            const derived = _pathParent(id);
            parentId = derived ? addRow(derived) : tree.root;
            tree.add(parentId, {
                id,
                role: ROLES.GROUP,
                name: '',
                actions: [],
                meta: { synthetic: true, segment: _lastSegment(id) },
            });
        } else {
            const explicit = row.parent == null ? '' : String(row.parent).trim();
            const derived = explicit || _pathParent(id);
            parentId = derived && derived !== id ? addRow(derived) : tree.root;
            tree.add(parentId, rowSpec(row, roleMap));
        }
        adding.delete(id);
        return id;
    };
    for (const id of byId.keys()) addRow(id);
    return tree;
}

function _rowId(row) {
    return String(row.id == null ? '' : row.id).trim();
}

/** rowsToTree(...).list() — the flat node list a wire client consumes. */
export function rowsToNodes(rows, opts = {}) {
    return rowsToTree(rows, opts).list();
}

/**
 * The ONE resolver for "what is this door's surface?". A host's own
 * `mapNodes` fold wins (it is explicit), then SPEC `nodes`, then the flat
 * `rows` a v1.5 door serves, folded with the same `rowsToNodes` every other
 * client uses. Returns null when the snapshot describes no surface at all, so
 * each caller refuses in its own words.
 *
 * Every consumer -- the audit, the MCP sidecar, the client's catalog/find/
 * pursue -- asked this question with its own hand-written ternary, and the
 * three of them answered "rows" with "no surface". One resolver, one answer.
 */
export function surfaceNodes(snap, mapNodes) {
    if (typeof mapNodes === 'function') {
        const mapped = mapNodes(snap);
        if (Array.isArray(mapped)) return mapped;
    }
    if (snap && Array.isArray(snap.nodes)) return snap.nodes;
    if (snap && Array.isArray(snap.rows)) {
        return rowsToNodes(snap.rows, { name: snap.surface || snap.name || 'surface' });
    }
    return null;
}

/**
 * Build a Bridge over a row list. Every node's declared verbs are wired to
 * `act(id, verb, value)`, so the two lanes act through the same function. A
 * handler that refuses (`{ok:false, reason}`) refuses the act; a handler may be
 * async (the bridge returns a promise for that act).
 *
 * @param {object} opts
 * @param {Array<object>} opts.rows
 * @param {Function} [opts.act]   (id, verb, value) => result | Promise<result>
 * @param {Function} [opts.see]   (opts) => capture descriptor | Promise<...>
 * @param {object}   [opts.roleMap]
 * @param {string}   [opts.name]
 * @param {string}   [opts.focus] a handle to focus at build time
 */
export function buildSurface(opts = {}) {
    const tree = rowsToTree(opts.rows, opts);
    const bridge = new Bridge({
        tree,
        name: opts.name || tree.get(tree.root)?.name || 'surface',
        see: opts.see,
        meta: opts.meta,
    });
    return wireSurface(bridge, opts.act, opts.focus);
}

/**
 * Build a Bridge over an ALREADY-SPEC node list (a door that serves `nodes`
 * instead of rows, e.g. a remote gamestruct door). Parent links are taken from
 * each node's `parent`; an orphan is attached to the root rather than lost.
 */
export function bridgeFromNodes(nodes, opts = {}) {
    const tree = treeFromNodes(nodes, opts);
    const bridge = new Bridge({
        tree,
        name: opts.name || tree.get(tree.root)?.name || 'surface',
        see: opts.see,
        meta: opts.meta,
    });
    return wireSurface(bridge, opts.act, opts.focus);
}

/**
 * Ingest a flat SPEC node list into a Tree. The first parentless node (or the
 * one whose parent is absent from the list) becomes the root; a synthetic root
 * is minted when the list has none.
 */
export function treeFromNodes(nodes, opts = {}) {
    const list = [];
    const seen = new Set();
    for (const n of Array.isArray(nodes) ? nodes : []) {
        if (!n || n.id == null) continue;
        const id = String(n.id);
        // A door may serve the same handle twice; the rows fold skips the
        // repeat, and a node list must behave the same way (a throw here would
        // crash a remote handler for a cosmetic door bug).
        if (seen.has(id)) continue;
        seen.add(id);
        list.push(n);
    }
    const byId = new Map(list.map((n) => [String(n.id), n]));
    const rootNode = list.find((n) => !n.parent || !byId.has(String(n.parent))) || null;
    const rootSpec = rootNode
        ? nodeSpec(rootNode)
        : { id: opts.rootId || 'root', role: ROLES.REGION, name: opts.name || 'surface' };
    const tree = new Tree(rootSpec);

    // Group by parent ONCE, then attach breadth-first. The old scan re-walked
    // the whole pending list per attachment, so a door that served a child
    // before its parent paid O(n^2): a 20k-node reverse chain took ~30 s.
    // `''` is the tree root: an orphan, or a parent the list does not carry.
    const kids = new Map();
    for (const n of list) {
        if (n === rootNode) continue;
        const id = String(n.id);
        const parent = n.parent == null ? '' : String(n.parent);
        const key = parent && parent !== id && byId.has(parent) ? parent : '';
        if (!kids.has(key)) kids.set(key, []);
        kids.get(key).push(n);
    }
    // Start at the ROOT NODE's key (its real id, or the synthetic root's), so
    // the walk descends the whole tree instead of stopping after one level.
    const queue = [rootNode ? String(rootNode.id) : tree.root];
    const attached = new Set();
    for (let head = 0; head < queue.length; head += 1) {
        const key = queue[head];
        for (const n of kids.get(key) || []) {
            const id = String(n.id);
            if (tree.has(id)) continue;
            tree.add(key, nodeSpec(n));
            attached.add(id);
            queue.push(id);
        }
    }
    // A parent CYCLE (a -> b -> a) is unreachable from the root by definition;
    // its members are attached flat rather than dropped.
    for (const n of list) {
        const id = String(n.id);
        if (n === rootNode || attached.has(id)) continue;
        tree.add(tree.root, nodeSpec(n));
    }
    return tree;
}

/** Wire a bridge's nodes to one act function + an optional focus. */
function wireSurface(bridge, act, focus) {
    const fn = typeof act === 'function' ? act : null;
    if (!fn) {
        // No `act` means the surface is a VIEW: leaving the verbs declared
        // would advertise tools that can only refuse (a catalog that lies).
        for (const node of bridge.tree.list()) node.actions = [];
    } else {
        for (const node of bridge.tree.list()) {
            if (!node.actions.length) continue;
            const handlers = {};
            for (const verb of node.actions) {
                handlers[verb] = (value) => fn(node.id, verb, value);
            }
            bridge.on(node.id, handlers);
        }
    }
    if (focus && bridge.tree.has(String(focus))) bridge.focus(String(focus));
    return bridge;
}

/** A row -> the SPEC node fields the tree ingests. */
function rowSpec(row, roleMap) {
    const id = String(row.id).trim();
    const kind = row.kind == null ? '' : String(row.kind).toLowerCase();
    let actions = Array.isArray(row.actions) ? row.actions.slice() : null;
    let role = row.role ? String(row.role) : '';
    const role0 = role;
    const mapped = kind ? _own(roleMap, kind) : undefined;
    if (!role && kind) role = mapped || ROLES.BUTTON;
    if (!role) role = actions && actions.length ? ROLES.BUTTON : ROLES.GROUP;
    if (!actions) {
        actions = SETTABLE_ROLES.has(role)
            ? [ACTIONS.SET_VALUE]
            : (isInteractiveRole(role) ? [defaultAction(role)] : []);
    }
    if (row.live === true && !isLiveRole(role)) role = ROLES.STATUS;
    const spec = {
        id,
        role,
        // No invented name: falling back to the raw id made a screen reader
        // read "u i colon start" and the audit call it clean. An unnamed row
        // stays unnamed, and the audit flags it (N6/N30).
        name: _text(row.name != null ? row.name : (row.action != null ? row.action : (row.label != null ? row.label : ''))),
        actions,
        description: _text(row.description != null ? row.description : (row.detail != null ? row.detail : '')),
        disabled: row.disabled === true,
        meta: Object.assign(
            {},
            row.meta && typeof row.meta === 'object' ? row.meta : {},
            kind ? { kind } : {},
            // An unmapped kind fell back to BUTTON. That is a guess, so it is
            // recorded: a host (or a doctor) can spot a container that was
            // silently made operable because its toolkit was not mapped.
            kind && !role0 && !mapped ? { kindMapped: false } : {},
        ),
    };
    if (row.value !== undefined) spec.value = row.value;
    for (const k of ['checked', 'selected', 'expanded', 'min', 'max', 'level']) {
        if (row[k] !== undefined) spec[k] = row[k];
    }
    return spec;
}

/** A SPEC node -> the fields the tree ingests (parent/children handled by add). */
function nodeSpec(n) {
    const spec = {
        id: String(n.id),
        role: n.role || ROLES.GROUP,
        name: n.name == null ? '' : String(n.name),
        description: n.description == null ? '' : String(n.description),
        disabled: n.disabled === true,
        meta: n.meta && typeof n.meta === 'object' ? n.meta : {},
    };
    // An omitted `actions` means "derive it from the role" (the Tree contract,
    // and what `rowsToTree` does). Forcing `[]` here made the SAME node list
    // lose its verbs over the remote path only: a button was actionable
    // in-process and inert through a door, which is the one thing the two
    // lanes must never do.
    if (Array.isArray(n.actions)) spec.actions = n.actions.slice();
    for (const k of ['value', 'checked', 'selected', 'expanded', 'min', 'max', 'level']) {
        if (n[k] !== undefined && n[k] !== null) spec[k] = n[k];
    }
    return spec;
}

/** The path prefix of a handle: `ns:a/b/c` -> `ns:a/b`; a flat id -> null. */
function _pathParent(id) {
    const colon = id.indexOf(':');
    if (colon < 0) return null;
    const ns = id.slice(0, colon);
    const local = id.slice(colon + 1);
    const slash = local.lastIndexOf('/');
    if (slash <= 0) return null;
    return ns + ':' + local.slice(0, slash);
}

function _lastSegment(id) {
    const slash = id.lastIndexOf('/');
    if (slash >= 0 && slash < id.length - 1) return id.slice(slash + 1);
    const colon = id.indexOf(':');
    return colon >= 0 && colon < id.length - 1 ? id.slice(colon + 1) : id;
}

function _text(v) {
    return v == null ? '' : String(v);
}

/** An own-property lookup (a `kind` of "constructor" must not find Object). */
function _own(obj, key) {
    return Object.prototype.hasOwnProperty.call(obj, key) ? obj[key] : undefined;
}
