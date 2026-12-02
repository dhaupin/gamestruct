/**
 * gamestruct — the HUMAN accessibility lane.
 *
 * This lane renders the SAME Bridge tree for a human who uses assistive
 * technology: a screen reader, a switch, voice control, or a keyboard alone.
 * It does three things and nothing else:
 *
 *   1. render(tree)      -> a platform-agnostic AT description of each node
 *                           (role, name, value, state, actions, focus order)
 *   2. focus order       -> the linear traversal a switch/keyboard user walks
 *   3. a11yDump()        -> the flat "[A11Y]" text an agent or a test reads
 *                           to prove the surface is describable at all
 *
 * The output is deliberately plain: a screen reader consumes ARIA roles and
 * accessible names; the SAME fields are what an automated a11y audit checks.
 * If a surface renders here, it renders to NVDA/JAWS/VoiceOver/TalkBack.
 *
 * Zero dependencies.
 */

import { ROLES, ACTIONS, isInteractiveRole, isControlRole, isLiveRole, LIVE_POLITENESS } from '../roles.mjs';

/**
 * Describe a single node for assistive technology.
 * Returns a platform-agnostic record a host maps onto its own AT API
 * (ARIA on the web, AccessKit in Godot, NSAccessibility on macOS, ...).
 */
export function describeNode(node) {
    const rec = {
        id: node.id,
        role: node.role,
        name: node.name,
        description: node.description || undefined,
        // ARIA-ish state, only when meaningful.
        disabled: node.disabled || undefined,
        // A node that declares NO verbs (an explicit `actions: []`, N8) is not
        // operable, so it is not a tab stop: focusable must agree with the
        // actionable set, or the human lane reaches a control the agent lane
        // has no tool for and the two lanes disagree about the same handle.
        focusable: isInteractiveRole(node.role) && !node.disabled && node.actions.length > 0,
        actions: node.actions.slice(),
    };
    if (node.value !== null && node.value !== undefined) rec.value = node.value;
    if (node.checked !== null && node.checked !== undefined) rec.checked = !!node.checked;
    if (node.selected !== null && node.selected !== undefined) rec.selected = !!node.selected;
    if (node.expanded !== null && node.expanded !== undefined) rec.expanded = !!node.expanded;
    if (node.min !== null && node.min !== undefined) rec.min = node.min;
    if (node.max !== null && node.max !== undefined) rec.max = node.max;
    if (node.level !== null && node.level !== undefined) rec.level = node.level;
    if (isLiveRole(node.role)) {
        rec.live = true;
        rec.politeness = Object.prototype.hasOwnProperty.call(LIVE_POLITENESS, node.role)
            ? LIVE_POLITENESS[node.role]
            : 'polite';
    }
    return rec;
}

/**
 * Render a whole tree for AT: the ordered node descriptions plus the linear
 * focus order (the tab/switch walk). `focusId` marks the current position.
 */
export function render(bridge) {
    const nodes = bridge.tree.list().map(describeNode);
    const focusOrder = bridge.tree.list()
        .filter((n) => isInteractiveRole(n.role) && !n.disabled && n.actions.length > 0)
        .map((n) => n.id);
    return {
        surface: bridge.name,
        focus: bridge.focusId,
        focusOrder,
        nodes,
    };
}

/**
 * The flat text dump an agent or a test reads. One line per node, in
 * traversal order, prefixed with the node's role. The current focus carries
 * a "*". This is the "is this surface describable at all" proof.
 */
export function a11yDump(bridge, opts = {}) {
    const lines = [];
    const focus = bridge.focusId;
    const indent = opts.indent !== false;
    // The depth rides the walk. Asking each node for its depth re-walked the
    // parent chain, so a 4000-deep tree cost 190 ms and grew quadratically --
    // on the dump the doctor and the audit print.
    const stack = [{ id: bridge.tree.root, depth: 0 }];
    const seen = new Set();
    while (stack.length) {
        const { id, depth } = stack.pop();
        if (seen.has(id)) continue;
        seen.add(id);
        const node = bridge.tree.get(id);
        if (!node) continue;
        const pad = indent ? '  '.repeat(depth) : '';
        const marker = node.id === focus ? '*' : ' ';
        const bits = [node.role];
        if (node.name) bits.push('"' + node.name + '"');
        if (node.value !== null && node.value !== undefined) bits.push('=' + JSON.stringify(node.value));
        if (node.checked !== null && node.checked !== undefined) bits.push(node.checked ? '[x]' : '[ ]');
        if (node.selected !== null && node.selected !== undefined) bits.push(node.selected ? '(selected)' : '(unselected)');
        if (node.expanded !== null && node.expanded !== undefined) bits.push(node.expanded ? '(open)' : '(closed)');
        if (node.disabled) bits.push('(disabled)');
        if (node.actions.length) bits.push('{' + node.actions.join(',') + '}');
        lines.push('[' + marker + '] ' + pad + bits.join(' '));
        for (let i = node.children.length - 1; i >= 0; i -= 1) {
            stack.push({ id: node.children[i], depth: depth + 1 });
        }
    }
    return lines.join('\n');
}

/**
 * A cheap a11y audit: the failures that break a screen reader most often.
 * Returns `{ ok, problems[] }`. This is a gate, not a grade -- a surface with
 * an unlabeled button, an unreachable interactive node, a glyph for a name or
 * two controls announcing one name is broken, not merely imperfect.
 *
 * `opts.allowDuplicates` is an array of `[handleA, handleB]` pairs that are
 * deliberately identical. The pair is exact: a real duplicate cannot hide
 * behind a pattern.
 */
export function audit(bridge, opts = {}) {
    return auditNodes(bridge.tree.list(), opts);
}

/**
 * The audit over a plain node list (a remote `observe().nodes` snapshot), so a
 * CI runner grades a door with the SAME law the in-process lane uses.
 */
export function auditNodes(nodes, opts = {}) {
    const problems = [];
    const allow = _duplicateAllowlist(opts.allowDuplicates);
    const byName = new Map();
    for (const node of nodes) {
        const interactive = isInteractiveRole(node.role);
        const actions = Array.isArray(node.actions) ? node.actions : [];
        if (interactive && !node.name) {
            problems.push({ id: node.id, problem: 'interactive node has no accessible name' });
        }
        // A CONTROL with no verbs is a dead control. A read-only `listitem` or
        // `option` that declares `[]` is lawful (N8) and is not focusable, so
        // flagging it was a false positive on every read-only list.
        if (isControlRole(node.role) && !node.disabled && actions.length === 0) {
            problems.push({ id: node.id, problem: 'control declares no action' });
        }
        if (node.role === ROLES.IMAGE && !node.description && !node.name) {
            problems.push({ id: node.id, problem: 'image has no alt text' });
        }
        if (!interactive || typeof node.name !== 'string' || !node.name.trim()) continue;
        const name = node.name.trim();
        if (isGlyphName(name)) {
            problems.push({ id: node.id, problem: 'accessible name "' + name + '" is a glyph, not speech' });
        }
        if (isPlaceholderName(name)) {
            problems.push({ id: node.id, problem: 'accessible name "' + name + '" is engine-generated, not authored' });
        }
        if (!byName.has(name)) byName.set(name, []);
        byName.get(name).push(node.id);
    }
    for (const [name, ids] of byName) {
        if (ids.length < 2 || _allowedPair(ids, allow)) continue;
        for (const id of ids) {
            const others = ids.filter((x) => x !== id).join(', ');
            problems.push({ id, problem: 'duplicate accessible name "' + name + '" (also: ' + others + ')' });
        }
    }
    return { ok: problems.length === 0, problems };
}

const PLACEHOLDER_PATTERNS = Object.freeze([
    /^@[^@\s]+@\d+(?:\/\d+)?$/i,                                                                                 // Godot @Button@463/464
    /^(?:button|label|node|control|item|panel|container|sprite|text|line_?edit|tab|option)\s*[-_ ]?\s*\d+$/i,     // Button2, Label5
]);

/**
 * A glyph is not speech: punctuation/symbols only, or one character, or a
 * 2-character mix that is not a word. A two-letter word ("OK", "No") is
 * speech and passes; a two-letter name is not a glyph by length alone.
 */
export function isGlyphName(name) {
    const t = String(name == null ? '' : name).trim();
    if (!t) return false;
    if (/^[\p{P}\p{S}\s]+$/u.test(t)) return true;
    if ([...t].length > 2) return false;
    return !/^[A-Za-z]{2}$/.test(t);
}

/** A name the engine assigned, not the author: @Button@463/464, Button2, Label5. */
export function isPlaceholderName(name) {
    const t = String(name == null ? '' : name).trim();
    if (!t) return false;
    return PLACEHOLDER_PATTERNS.some((re) => re.test(t));
}

function _duplicateAllowlist(pairs) {
    if (!Array.isArray(pairs)) return [];
    return pairs
        .filter((p) => Array.isArray(p) && p.length === 2)
        .map(([a, b]) => [String(a), String(b)]);
}

function _allowedPair(ids, allow) {
    if (ids.length !== 2) return false;
    const [a, b] = ids;
    return allow.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
}

export { ROLES, ACTIONS };
