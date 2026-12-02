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
 *   (`ns:a/b/c` -> `ns:a/b` -> `ns:a`), else the root. Missing ancestors are
 *   minted as GROUPs named by their last path segment.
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
    const tree = new Tree({
        id: opts.rootId || 'root',
        role: ROLES.REGION,
        name: opts.name || 'surface',
        meta: opts.meta,
    });
    const seen = new Set([tree.root]);
    const list = Array.isArray(rows) ? rows : [];
    for (const row of list) {
        if (!row || typeof row !== 'object') continue;
        const id = String(row.id == null ? '' : row.id).trim();
        if (!id || seen.has(id)) continue;
        const parent = _ensureParent(tree, id, row.parent, roleMap, seen);
        tree.add(parent, rowSpec(row, roleMap));
        seen.add(id);
    }
    return tree;
}

/** rowsToTree(...).list() — the flat node list a wire client consumes. */
export function rowsToNodes(rows, opts = {}) {
    return rowsToTree(rows, opts).list();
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
    const list = Array.isArray(nodes) ? nodes.filter((n) => n && n.id != null) : [];
    const byId = new Map(list.map((n) => [String(n.id), n]));
    const rootNode = list.find((n) => !n.parent || !byId.has(String(n.parent))) || null;
    const rootSpec = rootNode
        ? nodeSpec(rootNode)
        : { id: opts.rootId || 'root', role: ROLES.REGION, name: opts.name || 'surface' };
    const tree = new Tree(rootSpec);
    const pending = list.filter((n) => n !== rootNode);
    let progress = true;
    while (pending.length && progress) {
        progress = false;
        for (let i = 0; i < pending.length; i++) {
            const n = pending[i];
            const parent = n.parent == null ? '' : String(n.parent);
            if (!parent || tree.has(parent)) {
                tree.add(parent || tree.root, nodeSpec(n));
                pending.splice(i, 1);
                i -= 1;
                progress = true;
            }
        }
    }
    for (const n of pending) tree.add(tree.root, nodeSpec(n));
    return tree;
}

/** Wire a bridge's nodes to one act function + an optional focus. */
function wireSurface(bridge, act, focus) {
    const fn = typeof act === 'function' ? act : null;
    if (fn) {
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
    if (!role && kind) role = roleMap[kind] || ROLES.BUTTON;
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
        name: _text(row.name != null ? row.name : (row.action != null ? row.action : (row.label != null ? row.label : id))),
        actions,
        description: _text(row.description != null ? row.description : (row.detail != null ? row.detail : '')),
        disabled: row.disabled === true,
        meta: Object.assign(
            {},
            row.meta && typeof row.meta === 'object' ? row.meta : {},
            kind ? { kind } : {},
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
        actions: Array.isArray(n.actions) ? n.actions.slice() : [],
        disabled: n.disabled === true,
        meta: n.meta && typeof n.meta === 'object' ? n.meta : {},
    };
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

/** Ensure a parent handle exists (minting ancestors), then return it. */
function _ensureParent(tree, id, explicit, roleMap, seen) {
    if (explicit != null && String(explicit) !== '') {
        return _ensureHandle(tree, String(explicit), roleMap, seen);
    }
    const derived = _pathParent(id);
    return derived ? _ensureHandle(tree, derived, roleMap, seen) : tree.root;
}

function _ensureHandle(tree, id, roleMap, seen) {
    if (tree.has(id)) return id;
    const parent = _pathParent(id);
    const parentId = parent ? _ensureHandle(tree, parent, roleMap, seen) : tree.root;
    tree.add(parentId, { id, role: ROLES.GROUP, name: _lastSegment(id), actions: [] });
    seen.add(id);
    return id;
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
