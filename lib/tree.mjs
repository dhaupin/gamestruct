/**
 * gamestruct — the semantic tree.
 *
 * A Tree is the ONE representation both lanes read. It is a flat map of
 * nodes plus an ordered child list per parent, so it serializes cleanly (an
 * agent's `observe`) and walks cleanly (a screen reader's traversal order).
 *
 * A node is a small record:
 *   { id, role, name, value?, description?, actions[], disabled?, checked?,
 *     selected?, expanded?, min?, max?, level?, parent, children[], meta? }
 *
 * `id` is a STABLE HANDLE. It must not be a pixel, an index, or a rect: the
 * whole point is that the same id works for the human lane and the agent
 * lane, before and after a re-render. Handles are minted by `mintHandle`.
 *
 * Zero dependencies.
 */

import { ROLES, ACTIONS, isInteractiveRole, defaultAction } from './roles.mjs';

/**
 * Mint a stable handle. A handle is `<namespace>:<local>` where the local
 * part is stable across renders (a name, a path, an entity id) -- never a
 * positional index. Callers that have nothing stable may pass a counter,
 * but that is the exception the spec calls out, not the norm.
 */
export function mintHandle(namespace, local) {
    const ns = String(namespace || 'node').trim() || 'node';
    const loc = String(local == null ? '' : local).trim();
    if (!loc) throw new Error('mintHandle: a local part is required (a handle is not an index)');
    return ns + ':' + loc;
}

/**
 * Build a semantic tree from a plain description.
 *
 * `spec` is a recursive object:
 *   { id, role, name, value?, description?, actions?, disabled?, checked?,
 *     selected?, expanded?, min?, max?, level?, meta?, children?: [spec...] }
 *
 * Children may also be added after construction with `add`. The tree keeps
 * insertion order for `children` (the traversal order a screen reader uses).
 */
export class Tree {
    constructor(rootSpec) {
        this.nodes = new Map();
        this.root = null;
        if (rootSpec) {
            this.root = this._ingest(rootSpec, null);
        }
    }

    _ingest(spec, parentId) {
        if (!spec || !spec.id) {
            throw new Error('Tree: every node needs an id (a stable handle)');
        }
        const id = String(spec.id);
        if (this.nodes.has(id)) {
            throw new Error('Tree: duplicate handle "' + id + '" (handles are unique)');
        }
        const role = spec.role || ROLES.GROUP;
        // An explicit array is the node's declaration, even when it is empty
        // (a read-only list item has no verbs). Only an OMITTED `actions` is
        // derived from the role.
        const actions = Array.isArray(spec.actions)
            ? spec.actions.slice()
            : (isInteractiveRole(role) ? [defaultAction(role)] : []);
        const node = {
            id,
            role,
            name: spec.name == null ? '' : String(spec.name),
            value: spec.value === undefined ? null : spec.value,
            description: spec.description == null ? '' : String(spec.description),
            actions,
            disabled: !!spec.disabled,
            checked: spec.checked === undefined ? null : spec.checked,
            selected: spec.selected === undefined ? null : spec.selected,
            expanded: spec.expanded === undefined ? null : spec.expanded,
            min: spec.min === undefined ? null : spec.min,
            max: spec.max === undefined ? null : spec.max,
            level: spec.level === undefined ? null : spec.level,
            parent: parentId,
            children: [],
            meta: spec.meta && typeof spec.meta === 'object' ? spec.meta : {},
        };
        this.nodes.set(id, node);
        if (parentId) this.nodes.get(parentId).children.push(id);
        if (Array.isArray(spec.children)) {
            for (const child of spec.children) {
                this._ingest(child, id);
            }
        }
        return id;
    }

    /** Add a node under `parentId` (or under the root when parentId is null). */
    add(parentId, spec) {
        const parent = parentId || this.root;
        if (parent && !this.nodes.has(parent)) {
            throw new Error('Tree.add: unknown parent "' + parent + '"');
        }
        return this._ingest(spec, parent || null);
    }

    get(id) {
        return this.nodes.get(id) || null;
    }

    has(id) {
        return this.nodes.has(id);
    }

    /** Depth-first traversal in child order (iterative: a 10k-deep path must
     *  not overflow the call stack, and a corrupted `children` list must not
     *  loop forever). */
    walk(visit, startId) {
        const start = startId || this.root;
        if (!start) return;
        const stack = [start];
        const seen = new Set();
        while (stack.length) {
            const id = stack.pop();
            if (seen.has(id)) continue;
            seen.add(id);
            const node = this.nodes.get(id);
            if (!node) continue;
            visit(node);
            for (let i = node.children.length - 1; i >= 0; i -= 1) {
                stack.push(node.children[i]);
            }
        }
    }

    /** A flat, ordered list of every node (the read order). */
    list() {
        const out = [];
        this.walk((n) => out.push(n));
        return out;
    }

    /**
     * Remove a node and its whole subtree. Returns the number of handles
     * dropped (0 when the handle was already gone, so a caller can tell).
     *
     * A surface that can only grow is not a live surface: an enemy dies, a
     * dialog closes, a virtualized row scrolls away. `handle_absent` (N34) can
     * only be satisfied for a handle that was never added until the tree can
     * forget one. The root is the surface itself and cannot be removed.
     */
    remove(id) {
        const key = String(id);
        const node = this.nodes.get(key);
        if (!node) return 0;
        if (key === this.root) throw new Error('Tree.remove: the root is the surface and cannot be removed');
        const doomed = [];
        this.walk((n) => doomed.push(n.id), key);
        if (node.parent && this.nodes.has(node.parent)) {
            const siblings = this.nodes.get(node.parent).children;
            const at = siblings.indexOf(key);
            if (at !== -1) siblings.splice(at, 1);
        }
        for (const victim of doomed) this.nodes.delete(victim);
        return doomed.length;
    }

    /** Every node that accepts `action`. */
    byAction(action) {
        return this.list().filter((n) => !n.disabled && n.actions.includes(action));
    }

    /** Every node with `role`. */
    byRole(role) {
        return this.list().filter((n) => n.role === role);
    }

    /** The first node whose name matches (case-insensitive substring). */
    findByName(name, opts = {}) {
        const needle = String(name).toLowerCase();
        const role = opts.role || null;
        return this.list().find((n) =>
            (!role || n.role === role) && n.name.toLowerCase().includes(needle)) || null;
    }

    size() {
        return this.nodes.size;
    }

    /** A serializable snapshot (the agent's `observe` payload). */
    toJSON() {
        return {
            root: this.root,
            nodes: this.list(),
        };
    }
}

export { ROLES, ACTIONS };
