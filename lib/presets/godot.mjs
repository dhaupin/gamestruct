/**
 * gamestruct — the Godot UI preset.
 *
 * A Godot world already knows the engine class of every Control
 * (`ctrl.get_class().to_lower()`), and a door's `observe()` row carries it as
 * `kind`. This table is the ONE mapping from those kinds to the shared role
 * vocabulary, so a Godot world never re-invents it and two Godot worlds agree.
 *
 * It is a preset, not a law: a world may override any entry through
 * `rowsToTree(rows, { roleMap })`, and an explicit `role` on a row always wins.
 *
 * Zero dependencies.
 */

import { ROLES } from '../roles.mjs';

/** Godot engine class (lowercased) -> gamestruct role. */
export const GODOT_KINDS = Object.freeze({
    // world entities the a11y service appends after the UI
    entity: ROLES.LISTITEM,
    // buttons + toggles
    button: ROLES.BUTTON,
    checkbox: ROLES.CHECKBOX,
    checkbutton: ROLES.CHECKBOX,
    // text entry
    lineedit: ROLES.TEXTBOX,
    textedit: ROLES.TEXTBOX,
    // lists + trees
    itemlist: ROLES.LIST,
    tree: ROLES.TABLE,
    // sliders
    slider: ROLES.SLIDER,
    hslider: ROLES.SLIDER,
    vslider: ROLES.SLIDER,
    // pickers
    optionbutton: ROLES.COMBOBOX,
    // read-only text
    label: ROLES.TEXT,
    richlabel: ROLES.TEXT,
    // structure + status
    panel: ROLES.GROUP,
    panelcontainer: ROLES.GROUP,
    vboxcontainer: ROLES.GROUP,
    hboxcontainer: ROLES.GROUP,
    gridcontainer: ROLES.GROUP,
    margincontainer: ROLES.GROUP,
    centercontainer: ROLES.GROUP,
    scrollcontainer: ROLES.GROUP,
    tabcontainer: ROLES.TABLIST,
    tabbar: ROLES.TABLIST,
    progressbar: ROLES.PROGRESSBAR,
    textureprogressbar: ROLES.PROGRESSBAR,
});

/** Roles whose value a row can WRITE (the door's `set_value` verb). */
export const GODOT_SETTABLE = Object.freeze([
    ROLES.TEXTBOX, ROLES.SLIDER, ROLES.COMBOBOX, ROLES.CHECKBOX, ROLES.SWITCH,
]);

/**
 * Map a Godot kind to a role. An unknown kind is a BUTTON (the conservative
 * choice: an unknown operable control is still operable), unless the caller
 * supplies a fallback.
 */
export function godotRole(kind, fallback = ROLES.BUTTON) {
    const key = String(kind || '').toLowerCase();
    // Own-property: a kind of "constructor" must not find Object.
    return Object.prototype.hasOwnProperty.call(GODOT_KINDS, key) ? GODOT_KINDS[key] : fallback;
}
