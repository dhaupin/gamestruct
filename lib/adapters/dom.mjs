/**
 * gamestruct adapter — a live DOM subtree.
 *
 * The second surface that is not a game, and the one every web app already
 * has: an HTML element. `fromElement(el)` walks a real DOM subtree and builds
 * the SAME gamestruct tree the game and form adapters build, reading the
 * attributes an accessible page already carries (`role`, `aria-*`, `alt`,
 * `title`) and falling back to the tag name and text when they are absent.
 *
 * The receipt is sharper here than for the form: a page that is already
 * accessible to a screen reader is, with no extra markup, ALREADY a door an
 * agent can drive. The two lanes are not two features; they are one tree read
 * two ways.
 *
 * The walk duck-types the element interface (`tagName`, `children`,
 * `getAttribute`, `textContent`), so it runs against a real DOM in a browser
 * and against a plain fixture in Node — no jsdom, no dependency.
 *
 * Zero dependencies.
 */

import { Bridge } from '../bridge.mjs';
import { ROLES, ACTIONS, isInteractiveRole, defaultAction } from '../roles.mjs';

/** tag name -> role, for elements that carry no explicit `role`. */
const TAG_ROLES = Object.freeze({
    button: ROLES.BUTTON,
    a: ROLES.LINK,
    select: ROLES.COMBOBOX,
    textarea: ROLES.TEXTBOX,
    option: ROLES.OPTION,
    h1: ROLES.HEADING,
    h2: ROLES.HEADING,
    h3: ROLES.HEADING,
    h4: ROLES.HEADING,
    h5: ROLES.HEADING,
    h6: ROLES.HEADING,
    ul: ROLES.LIST,
    ol: ROLES.LIST,
    li: ROLES.LISTITEM,
    img: ROLES.IMAGE,
    nav: ROLES.NAVIGATION,
    main: ROLES.MAIN,
    form: ROLES.FORM,
    dialog: ROLES.DIALOG,
    table: ROLES.TABLE,
    tr: ROLES.TABLEROW,
    td: ROLES.TABLECELL,
    th: ROLES.TABLECELL,
    p: ROLES.TEXT,
    span: ROLES.TEXT,
    progress: ROLES.PROGRESSBAR,
});

/**
 * Roles whose accessible name comes from an explicit source (aria-label,
 * aria-labelledby, alt, title, a `label[for]`), NEVER from their own text.
 * A container's text is its CONTENT (a table's cells, a select's options), so
 * falling back to it would name the table "Alpha Beta Gamma" instead of the
 * caption a screen reader announces.
 */
const CONTAINER_ROLES = Object.freeze(new Set([
    ROLES.GROUP, ROLES.REGION, ROLES.LIST, ROLES.LISTBOX, ROLES.MENU,
    ROLES.DIALOG, ROLES.TABLIST, ROLES.TABPANEL, ROLES.TABLE, ROLES.TABLEROW,
    ROLES.NAVIGATION, ROLES.MAIN, ROLES.FORM, ROLES.COMBOBOX,
]));

/** input type -> role. */
const INPUT_ROLES = Object.freeze({
    text: ROLES.TEXTBOX,
    email: ROLES.TEXTBOX,
    tel: ROLES.TEXTBOX,
    url: ROLES.TEXTBOX,
    password: ROLES.TEXTBOX,
    search: ROLES.TEXTBOX,
    number: ROLES.TEXTBOX,
    checkbox: ROLES.CHECKBOX,
    radio: ROLES.RADIO,
    range: ROLES.SLIDER,
    submit: ROLES.BUTTON,
    button: ROLES.BUTTON,
    reset: ROLES.BUTTON,
});

/**
 * Build a Bridge from a DOM subtree.
 * @param {object} rootEl  a DOM element (or a duck-typed fixture)
 * @param {object} [opts]
 * @param {(handle:string, verb:string, value?:any)=>any} [opts.act]  the door call
 * @param {string} [opts.surface]
 */
export function fromElement(rootEl, opts = {}) {
    const act = typeof opts.act === 'function' ? opts.act : null;
    const bridge = new Bridge({
        name: opts.surface || _name(rootEl) || _tag(rootEl) || 'dom',
        meta: { source: 'dom' },
    });

    const seen = new Set();
    // One index for the whole walk: `_labelText` used to scan the entire
    // subtree for every field, so a form with N fields over M nodes cost N*M.
    const ctx = { labels: _labelIndex(rootEl) };
    _walk(rootEl, rootEl, bridge.tree.root, bridge, act, seen, [], ctx);
    return bridge;
}

/**
 * The gamestruct role for a DOM element: explicit `role` wins, then the tag
 * (and input type). Returns `null` for elements that carry no semantics.
 */
const KNOWN_ROLES = new Set(Object.values(ROLES));

export function roleFor(el) {
    const explicit = _attr(el, 'role');
    const tag = _tag(el);
    if (explicit && KNOWN_ROLES.has(String(explicit))) return String(explicit);

    let mapped = null;
    if (tag === 'input') {
        const type = String(_attr(el, 'type') || 'text').toLowerCase();
        // A hidden input is never exposed to assistive tech; it is not a
        // control, so it is not a node.
        if (type === 'hidden') return null;
        mapped = Object.prototype.hasOwnProperty.call(INPUT_ROLES, type) ? INPUT_ROLES[type] : ROLES.TEXTBOX;
    } else if (tag === 'a') {
        mapped = _attr(el, 'href') != null ? ROLES.LINK : ROLES.TEXT;
    } else if (tag === 'select' && _attr(el, 'multiple') != null) {
        // A multi-select is a listbox, not a combobox: its options are always open.
        mapped = ROLES.LISTBOX;
    } else {
        mapped = Object.prototype.hasOwnProperty.call(TAG_ROLES, tag) ? TAG_ROLES[tag] : null;
    }
    // An INVALID role is ignored for OPERABILITY (ARIA): a `<button
    // role="foobar">` stays a button. A role we do not know on an element with
    // no semantics of its own is kept as structure (a `<div role="banner">`).
    if (mapped) return mapped;
    return explicit ? String(explicit) : null;
}

/**
 * The accessible name for a DOM element, in the order assistive tech uses:
 * aria-label, aria-labelledby (resolved by id), alt (images), title, the
 * label's text, placeholder, then the element's own trimmed text.
 */
export function nameFor(el, rootEl, ctx = null) {
    // The accname order a browser actually computes: aria-labelledby /
    // aria-label / alt, then a NATIVE label (wrapping or `for=`), then title,
    // then placeholder, then the element's own text. The placeholder used to
    // outrank a real `<label for>` -- a screen reader read "you@example.com"
    // where Chromium read "Email address".
    const aria = _explicitName(el, rootEl, false);
    if (aria) return aria;

    // A WRAPPING `<label>Name <input></label>` names its field: the most common
    // form pattern there is. `closest` exists on a real DOM only; a fixture
    // that lacks it keeps the attribute path.
    const native = _wrappingLabel(el) || _labelText(el, rootEl, ctx);
    if (native) return native;

    const title = _attr(el, 'title');
    if (title && String(title).trim()) return String(title).trim();

    const placeholder = _attr(el, 'placeholder');
    if (placeholder && _isField(_tag(el))) return String(placeholder).trim();

    return _text(el).trim();
}

/** The name sources ARIA ranks above an element's own text. */
function _explicitName(el, rootEl, withTitle = true) {
    const label = _attr(el, 'aria-label');
    if (label) return String(label).trim();

    const labelledby = _attr(el, 'aria-labelledby');
    if (labelledby && rootEl) {
        const names = String(labelledby).split(/\s+/)
            .map((id) => _byId(rootEl, id))
            .filter(Boolean)
            .map((node) => _text(node).trim())
            .filter(Boolean);
        if (names.length) return names.join(' ');
    }

    const alt = _attr(el, 'alt');
    if (alt) return String(alt).trim();

    if (withTitle) {
        const title = _attr(el, 'title');
        if (title) return String(title).trim();
    }

    return '';
}

/** A stable handle: `dom:<id>` when the element has an id, else a tag path. */
export function handleFor(el, indexPath) {
    const id = _attr(el, 'id');
    if (id) return 'dom:' + String(id).replace(/\s+/g, '-');
    const tag = _tag(el) || 'node';
    const idx = indexPath.length ? indexPath.join('.') : '0';
    return 'dom:' + tag + '[' + idx + ']';
}

// -- internals --------------------------------------------------------------

function _walk(el, rootEl, parentId, bridge, act, seen, indexPath, ctx) {
    if (!el || _hidden(el)) return;
    const tag = _tag(el);

    // A label with a `for` is a name source, not a node of its own.
    const role = roleFor(el);
    let myParent = parentId;

    if (role) {
        const handle = handleFor(el, indexPath);
        if (seen.has(handle)) {
            myParent = parentId; // duplicate id: keep the first, do not double-add
        } else {
            seen.add(handle);
            const node = _node(el, rootEl, role, handle, ctx);
            bridge.tree.add(parentId, node);
            if (act && isInteractiveRole(role)) _wire(bridge, act, handle, node);
            myParent = handle;
        }
    }

    const children = _children(el);
    for (let i = 0; i < children.length; i += 1) {
        _walk(children[i], rootEl, myParent, bridge, act, seen, indexPath.concat(i), ctx);
    }
}

function _node(el, rootEl, role, handle, ctx) {
    const name = CONTAINER_ROLES.has(role)
        ? (_explicitName(el, rootEl) || _labelText(el, rootEl, ctx) || _caption(el))
        : nameFor(el, rootEl, ctx);
    const node = {
        id: handle,
        role,
        name,
        actions: [],
    };
    const desc = _attr(el, 'aria-description') || _attr(el, 'title');
    if (desc && String(desc).trim() !== node.name) node.description = String(desc).trim();

    if (_attr(el, 'aria-disabled') === 'true' || _prop(el, 'disabled') === true) node.disabled = true;

    if (role === ROLES.CHECKBOX || role === ROLES.RADIO || role === ROLES.SWITCH) {
        node.checked = _attr(el, 'aria-checked') === 'true' || _prop(el, 'checked') === true;
    } else {
        const value = _valueOf(el, role);
        if (value !== null) node.value = value;
    }
    // An option (or any aria-selected widget) carries its selected state: a
    // screen reader announces "selected", and an agent reads it from observe.
    if (role === ROLES.OPTION || _attr(el, 'aria-selected') != null) {
        node.selected = _isSelected(el);
    }

    const min = _attr(el, 'aria-valuemin');
    const max = _attr(el, 'aria-valuemax');
    if (min != null && Number.isFinite(Number(min))) node.min = Number(min);
    if (max != null && Number.isFinite(Number(max))) node.max = Number(max);
    const level = _attr(el, 'aria-level');
    if (level != null && Number.isFinite(Number(level))) {
        node.level = Number(level);
    } else if (/^h[1-6]$/.test(_tag(el))) {
        // A heading's level is its TAG unless aria-level overrides it; a screen
        // reader navigates by it, and the agent should see the same outline.
        node.level = Number(_tag(el)[1]);
    }
    const expanded = _attr(el, 'aria-expanded');
    if (expanded != null) node.expanded = expanded === 'true';

    if (isInteractiveRole(role)) node.actions = [defaultAction(role)];
    if (role === ROLES.LINK && _attr(el, 'href') != null) node.actions = [ACTIONS.ACTIVATE];
    return node;
}

function _wire(bridge, act, handle, node) {
    // Wire EXACTLY the verbs the node declares. Registering a handler for an
    // undeclared verb would only be refused by act() (N9), so it is dead code
    // that hides a role-mapping mistake.
    const handlers = {};
    for (const verb of node.actions) handlers[verb] = (v) => act(handle, verb, v);
    bridge.on(handle, handlers);
}

function _valueOf(el, role) {
    if (role === ROLES.OPTION) {
        const own = _attr(el, 'value');
        return own != null ? String(own) : _text(el).trim();
    }
    const aria = _attr(el, 'aria-valuenow');
    // A non-numeric aria value is kept AS TEXT: `Number("abc")` is NaN, and
    // NaN serializes to `null` over the wire, silently erasing the value.
    if (aria != null) return _numberOrText(aria);
    const val = _prop(el, 'value');
    if (val != null && val !== '') return val;
    if (role === ROLES.PROGRESSBAR) {
        const now = _attr(el, 'value');
        if (now != null) return _numberOrText(now);
    }
    return null;
}

function _numberOrText(raw) {
    const n = Number(raw);
    return Number.isFinite(n) ? n : String(raw);
}

/** The text of a table's own `<caption>` (its accessible name). */
function _caption(el) {
    if (_tag(el) !== 'table') return '';
    for (const child of _children(el)) {
        if (_tag(child) === 'caption') {
            const text = _text(child).trim();
            if (text) return text;
        }
    }
    return '';
}

/** The text of a `<label>` that WRAPS this element (a real DOM only). */
function _wrappingLabel(el) {
    if (typeof el.closest !== 'function' || !_isField(_tag(el))) return '';
    let wrap = null;
    try {
        wrap = el.closest('label');
    } catch {
        return '';
    }
    return wrap ? _text(wrap).trim() : '';
}

/** An option/aria-selected widget is selected: live state first, then attribute. */
function _isSelected(el) {
    const aria = _attr(el, 'aria-selected');
    if (aria != null) return aria === 'true';
    const prop = _prop(el, 'selected');
    if (typeof prop === 'boolean') return prop;
    return _attr(el, 'selected') != null;
}

function _name(el) {
    const aria = _attr(el, 'aria-label');
    if (aria) return String(aria).trim();
    const tag = _tag(el);
    return tag ? tag : '';
}

function _byId(rootEl, id) {
    // The id is DATA, not selector text: `aria-labelledby="a, body"` used to
    // build `#a, body`, a VALID selector that matched <body> -- the whole page's
    // text became the name. Escape it, and fall back to a scan where the
    // platform has no CSS.escape.
    if (rootEl.querySelector && typeof CSS !== 'undefined' && typeof CSS.escape === 'function') {
        try { return rootEl.querySelector('#' + CSS.escape(id)); } catch { return null; }
    }
    const stack = [rootEl];
    for (let head = 0; head < stack.length; head += 1) {
        const node = stack[head];
        if (_attr(node, 'id') === id) return node;
        for (const c of _children(node)) stack.push(c);
    }
    return null;
}

/** label[for=id] -> its text, indexed once per walk (first label wins). */
function _labelIndex(rootEl) {
    const map = new Map();
    const stack = [rootEl];
    for (let head = 0; head < stack.length; head += 1) {
        const node = stack[head];
        if (_tag(node) === 'label') {
            const target = _attr(node, 'for');
            if (target && !map.has(target)) {
                const text = _text(node).trim();
                if (text) map.set(target, text);
            }
        }
        for (const c of _children(node)) stack.push(c);
    }
    return map;
}

function _hidden(el) {
    if (_attr(el, 'aria-hidden') === 'true') return true;
    if (_prop(el, 'hidden') === true) return true;
    const style = _prop(el, 'style');
    if (style && typeof style.display === 'string' && style.display === 'none') return true;
    return false;
}

function _isField(tag) {
    return tag === 'input' || tag === 'textarea' || tag === 'select';
}

/** A `label for=<id>` elsewhere in the subtree names its field. */
function _labelText(el, rootEl, ctx) {
    const id = _attr(el, 'id');
    if (!id || !_isField(_tag(el))) return '';
    if (ctx && ctx.labels) return ctx.labels.get(id) || '';
    return _labelIndex(rootEl).get(id) || '';
}

function _tag(el) {
    return el && el.tagName ? String(el.tagName).toLowerCase() : '';
}

function _attr(el, name) {
    if (!el) return null;
    if (typeof el.getAttribute === 'function') return el.getAttribute(name);
    if (el.attributes && typeof el.attributes === 'object') return el.attributes[name] != null ? el.attributes[name] : null;
    return null;
}

function _prop(el, name) {
    return el ? el[name] : undefined;
}

function _children(el) {
    if (!el) return [];
    const kids = el.children;
    if (!kids) return [];
    return typeof kids.length === 'number' ? Array.from(kids) : [];
}

function _text(el) {
    if (!el) return '';
    if (el.textContent != null) return String(el.textContent);
    // Fixture path: concatenate direct text nodes.
    const kids = _children(el);
    return kids.map((c) => (c.nodeType === 3 ? String(c.data || '') : '')).join('');
}

export { ROLES, ACTIONS };
