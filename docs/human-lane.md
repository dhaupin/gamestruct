---
permalink: human-lane/
layout: default
title: The human lane
description: Roles, accessible names, focus order, and the a11y audit - the assistive-technology rendering of the gamestruct tree.
nav_order: 3
---

# The human lane

The human lane renders the semantic tree for **assistive technology**: a screen
reader, a switch, voice control, or a keyboard alone. It produces three things.

## render(bridge)

A platform-agnostic AT description of every node plus the linear focus order -
the walk a switch or keyboard user makes.

```js
import { human } from 'gamestruct'

const r = human.render(bridge)
r.focusOrder   // ['ui:start', 'ui:volume', 'ui:mute'] - the tab/switch walk
r.nodes        // [{ id, role, name, value?, focusable, actions, selected?, live?, ... }]
```

A host maps this record onto its own AT API: ARIA on the web, AccessKit in
Godot, `NSAccessibility` on macOS. The fields are the fields every platform
already understands. `checked`, `selected` and `expanded` carry the widget
state a screen reader announces ("checked", "selected", "expanded"); a select's
options are `option` nodes with their `selected` state, in the focus order and
in the agent catalog alike.

## a11yDump(bridge)

A flat text dump - one line per node, in traversal order, with the focus
marked. This is the "is this surface describable at all" proof.

```text
[*] region "demo"
[ ]   button "Start game" {activate}
[ ]   slider "Volume" =50 {set_value}
[ ]   checkbox "Mute" [ ] {activate}
[ ]   status "Ready"
```

If a surface cannot produce this, it cannot produce a screen-reader
experience. It is the cheapest possible gate.

## audit(bridge)

A gate, not a grade. It flags the failures that actually break a screen reader.
Every check is on by default:

| check | what fails | why |
|-------|------------|-----|
| `missing-name` | an interactive node with no accessible name | a screen reader says "button" and nothing else |
| `missing-action` | a control (`button`, `link`, `textbox`, ...) that declares no action | a dead control: the role promises operation and nothing answers. A read-only `listitem`/`option` is lawful (N8) and is not flagged |
| `missing-alt` | an image with no alt text | a picture with no description is invisible |
| `glyph-name` | a name of 1-2 characters (unless a two-letter word) or only punctuation/symbols | a glyph is not speech: `P`, `*`, `$` |
| `placeholder-name` | a name the engine generated (`@Button@463/464`, `Button2`, `Label5`) | the engine named it, not the author |
| `duplicate-name` | two or more interactive nodes sharing one name, different handles | two controls, one announcement: a screen reader cannot tell them apart |

```js
const { ok, problems } = human.audit(bridge)
// problems: [{ id: 'ui:say', problem: 'duplicate accessible name "Say" (also: ui:chat)' }]
```

A duplicate failure names the handle and its partner. A deliberate duplicate is
allowed only by naming the exact pair, never a pattern:

```js
human.audit(bridge, { allowDuplicates: [['ui:say', 'ui:chat']] })
```

`auditNodes(nodes)` applies the same law to a plain `observe().nodes` snapshot,
so a CI runner grades a remote door with one implementation. A *stale* name
(built before the value it reads) is not statically detectable; `duplicate-name`
catches its most common symptom, several controls announcing one sentence.

Run it in CI. A surface that passes `audit` is not merely "more accessible" -
it is *usable* by a person who cannot see it.

## Run it in CI (`gamestruct audit`)

The CLI is the same law over a wire. Point it at a running door or an embedded
facade; it never needs a browser.

```bash
gamestruct audit --door http://127.0.0.1:3789
gamestruct audit --embedded ./hud-facade.mjs --json
gamestruct audit --door http://127.0.0.1:3789 --wait-for '{"in_world":true}'
```

The exit code is the contract: **0** clean, **1** audit failures (one line per
failing node, keyed by the handle), **2** unreachable or no nodes. A dead
connection can never read as a passing audit.

`--embedded <module>` imports a module exporting either a ready `facade` or
`{ callbacks, read }` (the embedded binding builds the facade). `--map-nodes
<module>` folds a world door that serves its own snapshot instead of `nodes`;
a door that serves the v1.5 `rows` shape needs no flag, because the audit
folds it with the same N32 fold every other client uses.
`--allow-duplicate a,b` declares one exact duplicate pair (repeatable).
`--json` prints the report a pipeline reads.

```json
{
  "ok": false,
  "transport": "http",
  "surface": "hud",
  "nodes": 37,
  "problems": [{ "id": "ui:chat_channel", "problem": "duplicate accessible name \"Say\" (also: ui:chat_tab)" }]
}
```
