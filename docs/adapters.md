---
permalink: adapters/
layout: default
title: Adapters
description: The synmergia (world), vant (brain), webform, and dom reference adapters, plus the rows fold - how any surface exposes a door, and how a brain drives one.
nav_order: 6
---

# Adapters

An adapter connects a real system to the bridgeworks. Reference adapters ship
for the two sides of the game lane (a world, a brain) and for two surfaces that
are not games at all (an HTML form, a live DOM subtree).

## synmergia - the world (a door)

[Synmergia](https://github.com/dhaupin/synmergia) is a Godot MMORPG. Its adapter
builds a gamestruct tree from a world snapshot and registers handlers that
forward to the game's own verbs. It is the reference **world** adapter: a game
does not adopt gamestruct by rewriting itself - it writes ONE function that maps
its own state to a tree, and both lanes fall out.

```js
import { buildBridge } from 'gamestruct/adapters/synmergia'

const bridge = buildBridge(snapshot, {
  send: (verb, args) => door.call(verb, args),
})
// world:player:hp            progressbar "Health" =80 (max 100)
// world:target               status "Target" =Wolf
// world:wolf_1               listitem "Attack Wolf"   (the door's own handle)
// ui:MainMenu/.../StartButton button "Start game"     (the door's own handle)
```

The snapshot is the door's REAL `observe()` shape (player / target / party /
actions / events); a partial world still renders. **The handle law:** the door's
`actions[].id` is already a stable handle (`ui:<path>` / `world:<id>`) the door
resolves itself, so the adapter reuses it UNCHANGED - `act(handle)` forwards the
exact string the door's `activate_by_id` matches. Events feed the ring
(`pushLog`), so the human lane's live region and the agent lane's `events`
cursor read the same stream.

### Seeing the world (the eyes)

Pass a `see` sender and the bridge gains eyes: `see()` forwards the door's own
`/see` verb, which captures the live frame to a PNG and answers a path. The
pixels never cross the wire.

```js
const bridge = buildBridge(snapshot, {
  send: (verb, args) => door.call(verb, args),
  see:  (verb, args) => door.call(verb, args),   // door /see -> { path, bytes, width, height }
})
await bridge.see({ label: 'world' })
// { ok: true, path: '/abs/captures/agent/see_world_001.png', width: 1280, height: 720 }
agent.toolCatalog(bridge)   // includes the `see` tool
```

Omit `see` and the surface is honestly blind (`{ ok:false, reason:'this surface
has no eyes' }`), advertising no `see` tool - the door only has eyes when the
game is actually rendering.

## vant - the brain (a client)

[Vant](https://github.com/dhaupin/vant) is an agent brain. Its adapter is the
**client** half: it drives any gamestruct door - an in-process `Bridge`, or a
remote HTTP/MCP endpoint - through the four primitives (and the eyes).

```js
import { DoorClient, pursueOne } from 'gamestruct/adapters/vant'

const client = new DoorClient({ url: 'https://door.example', token: '...' })
await client.observe()
await client.find({ role: 'button', name: 'start' })   // locate a handle
await client.act('ui:start')
await client.see({ label: 'look' })                    // the eyes (GET /see)

// play with no objective: ONE want, ONE act, the SAME lane
await pursueOne(client)
```

A brain never learns whether the world is local or remote. `pursueOne` is the
"leisure" move: pick an affordance and do it once - the lane used without a
goal, never a second protocol. It reads a world door through the same
`mapNodes` normalizer `catalog()` and `find()` use, so it works on a door that
serves its own snapshot. `see()` is the brain's sight: it returns a descriptor
the brain reads with its own vision.

Remote calls ride an **injectable transport** (SPEC N25): pass `fetch` to route
every request through your own wall (SSRF/DNS-rebinding refusal, circuit
breaker). The default is the global `fetch`, so the reference stays usable
standalone. A refusal body (`{ ok:false, reason }`, HTTP `409`/`408`) crosses
the wire as DATA (N26) - the door's own reason comes back verbatim, never
collapsed into a generic `http <status>`.

```js
const client = new DoorClient({ url, fetch: myWalledFetch })
```

A third target is a **same-page embedded door** (SPEC N27) - a host behind a
language boundary that cannot marshal objects (wasm, FFI, a native addon).
Wrap it with the embedded binding and pass the facade; the client code above is
unchanged, so a brain never learns which transport it is on:

```js
import { createFacade } from 'gamestruct/embedded'

const facade = createFacade({
  callbacks: { observe, act, events },  // your host callbacks, JSON string in
  read: () => window.__synAgentResult,  // YOUR side channel, injected
})
const client = new DoorClient({ embedded: facade })
```

A WORLD door serves its own snapshot (`observe()` is a live world: `player`,
`actions[]`, `events[]`), not a serialized tree. Give the client a `mapNodes`
normalizer and `catalog()` folds that wire shape into the SPEC node shape:

```js
import { DoorClient } from 'gamestruct/adapters/vant'
import { doorNodes } from 'gamestruct/adapters/synmergia'

const client = new DoorClient({ url: 'http://127.0.0.1:3799', mapNodes: doorNodes })
const cat = await client.catalog()   // tools built from the door's OWN handles
```

`doorNodes` folds the **whole** snapshot through the same population path as
the in-process `buildBridge`, so a remote brain sees the player's health, the
target, the party and the log - not just the action bar. Remote and local
cannot describe different worlds.

Omit `mapNodes` and the client expects the door to serve `nodes` directly (the
SPEC shape); a door that serves neither refuses honestly. A world door's
snapshot has no capability field, so state its eyes explicitly with
`canSee: true` if it serves `/see`; otherwise the catalog advertises no eye
(N29).

### The live play-test harness

`labs/playtest.mjs` is a reference BRAIN: it drives a RUNNING door through all
five primitives - `observe`, `act`, `wait_for`, `events`, and `see` - reading
the door's own handles live (never a hardcoded id) and capturing a frame at
every step. It is where the eyes earn their keep.

```bash
node labs/playtest.mjs --url http://127.0.0.1:3799
node labs/playtest.mjs --url http://127.0.0.1:3799 --journey login
```

## webform - the surface that is not a game (the generality receipt)

gamestruct was born in games, but the contract is not a game contract: it is
the contract between ANY surface and both audiences. The `webform` adapter
proves it by taking the most ordinary surface there is - a plain HTML form -
and building the SAME tree the game adapter builds. No game loop, no player,
no HP: labeled fields, a submit, and a status region.

```js
import { buildBridge, readValues, validate } from 'gamestruct/adapters/webform'

const bridge = buildBridge({
  surface: 'contact',
  fields: [
    { id: 'name',  label: 'Your name', type: 'text',  required: true },
    { id: 'email', label: 'Email',     type: 'email', required: true },
    { id: 'plan',  label: 'Plan',      type: 'radio',  options: ['Free', 'Pro'] },
    { id: 'body',  label: 'Message',   type: 'textarea' },
  ],
  submit: { label: 'Send' },
}, { send: (verb, args) => fetch('/contact', { method: 'POST', body: JSON.stringify(args) }) })

// form:field:name   textbox "Your name" {set_value}
// form:field:plan   group "Plan"  ->  radio "Free" / radio "Pro"
// form:submit       button "Send"
```

An HTML `type` maps to a gamestruct role (`text`/`textarea` -> textbox,
`select` -> combobox, `radio` -> a group of radios, `range` -> slider). Field
edits are **local** - a change mutates the node and records a ring event both
lanes can read - and the door call fires **once, at submit**. Submit refuses an
invalid form by name (`required`, a malformed email) and announces the refusal
on the live region, so the human lane hears it and the agent lane reads it as
an event. Same four primitives, same two lanes, a surface that is not a game.

## dom - the second non-game surface (an accessible page is already a door)

The sharpest generality receipt is the DOM itself. `fromElement(el)` walks a
live element subtree into the same tree, reading the attributes an accessible
page already carries - `role`, `aria-*`, `alt`, `title`, and a `label[for]`
that names its field - and falling back to the tag name and text when they are
absent. A page that is already accessible to a screen reader needs NO extra
markup to become a door an agent can drive: the two lanes are one tree read two
ways.

```js
import { fromElement } from 'gamestruct/adapters/dom'

const bridge = fromElement(document.querySelector('form#login'), {
  act: (handle, verb, value) => callDoor(handle, verb, value),
})
// dom:user  textbox "Username" {set_value}
// dom:go    button "Log in" {activate}
// dom:plan  combobox "Plan" {set_value}
//   dom:option[...]  option "Free" ="free" (selected) {select}
```

The walk keeps the structure a screen reader needs: `<nav>`, `<main>` and
`<form>` become landmarks, a `<table>` keeps its rows and cells, and every
`<option>` is a selectable `option` node with its `value` and `selected` state
- so the agent lane can pick a choice by name instead of guessing an index.
A `<select multiple>` is a `listbox`. A container is named by `aria-label`,
`aria-labelledby`, `alt`, `title` or a `label[for]`, never by the text of its
contents (an unlabeled `<select>` is flagged by the a11y audit, not named
"Free Pro").

The walk duck-types the element interface (`tagName`, `children`,
`getAttribute`, `textContent`), so it runs against a real DOM in a browser and
against a plain fixture in Node - zero dependencies, no jsdom.

## the surface fold (rows -> tree)

A native UI toolkit cannot hand over a gamestruct tree; it can hand over a flat
list of what it exposes. That is what most accessibility APIs give a host
cheaply - one row per element. `gamestruct/surface` folds that list into the
ONE tree, so a world writes ONE function (its rows) and both lanes, the audit
and the catalog fall out.

```js
import { buildSurface } from 'gamestruct/surface'
import { GODOT_KINDS } from 'gamestruct/presets/godot'

const bridge = buildSurface({
  rows: () => a11y.snapshotRows(),          // [{ id, kind, name, value, disabled }]
  act: (id, verb, value) => door.act(id, verb, value),
  see: (opts) => door.see(opts),
  roleMap: GODOT_KINDS,                     // a preset, or your own table
  name: 'synmergia',
})
```

A row is `{ id, role? | kind?, name? | action? | label?, value?,
description? | detail?, actions?, disabled?, live?, parent? }`. The fold keeps
the handle unchanged, takes the hierarchy from the path prefix of the handle
(`ui:MainMenu/MenuButtons/Start` nests under two minted groups - unnamed and
marked `meta.synthetic`, because the contract does not invent speech from an
identifier), maps a `kind`
through the table (an unmapped kind is a button), derives an omitted `actions`
from the role and honors an explicit array (including `[]`), and promotes a
`live: true` row to `status`. SPEC **N32** is the law; the fold is the
contract's job, not the world's.

`rowsToNodes` returns the wire shape, `bridgeFromNodes` rebuilds a bridge from
it, and `treeFromNodes` ingests a SPEC node list from a door that serves
`nodes` directly. A world that already emits a tree never calls any of them.

A CLIENT should not have to know which of the three a door chose. Ask
`surfaceNodes(snapshot, mapNodes)` and it answers with the node list whichever
shape the door served - a host `mapNodes` fold first, then SPEC `nodes`, then
`rows` folded through the same N32 fold - or `null` when the snapshot
describes no surface at all. The audit, `gamestruct mcp`, and the vant
client's `catalog`/`find`/`pursueOne` all ask it, which is why a rows door is
auditable and agent-drivable with no adapter at all.

## eyestruct - the eyes (a capture adapter)

`see` is optional (SPEC N22-N24): a surface with a renderer answers with a
small descriptor and the frame stays on the host. The reference capture lane is
[eyestruct](https://docs.creadev.org/eyestruct/), and
`gamestruct/adapters/eyestruct` is the bridge between the two contracts - one
implementation, two modes.

```js
import { Bridge } from 'gamestruct';
import { createSeeAdapter } from 'gamestruct/adapters/eyestruct';

const bridge = new Bridge({
    name: 'hud',
    // One implementation, two modes: both shell `eyestruct spot`.
    // A host may bind its live page once, so an agent's see({ label }) is a
    // live capture and the agent never names an endpoint.
    see: createSeeAdapter({ session: 'http://127.0.0.1:9222' }),
});

await bridge.see({ url: 'http://127.0.0.1:8080/' }); // { ok, path, url, mime, bytes, width, height, elements }
await bridge.see({ session: 'ws://127.0.0.1:9222/devtools/browser/abc', sessionTarget: '8138' });
```

- **URL mode** delegates to `eyestruct spot --json <url>` and normalizes its
  receipt (`file`, `bytes`, `elementsMapped`, `exec`, `viewport`) to the `see`
  descriptor.
- **Session mode** delegates to `eyestruct spot --session <endpoint> --json`
  (eyestruct 1.4.0): it CONNECTS to a browser already showing the page, takes
  the frame, removes its overlay and DISCONNECTS - the session is borrowed for
  one frame, never closed. That is how a canvas whose state is not in its URL
  (a running game) gets eyes. The endpoint is a DevTools websocket (`ws://`) or
  a CDP url (`http://host:port`); `sessionTarget` picks a tab by URL substring.
- **`captureSession`** stays as the override for a host that already holds its
  own page handle; it receives the same normalized endpoint.
- **Honest refusals**: no adapter is `this surface has no eyes` and no `see`
  tool (N22); a missing eyestruct is a named reason, never a throw; an endpoint
  that is not `ws(s)://`/`http(s)://` is refused before the tool runs; a blank
  frame crosses as eyestruct's `CAPTURE_TOO_SKELETAL`.

Zero dependencies: `spot` and `captureSession` are injected, and the CLI is
shelled, never imported. The bootstrap for a runner without chrome is in the
[CI guide](/ci/).
