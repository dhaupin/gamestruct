---
permalink: contract/
layout: default
title: The contract
description: The four primitives (observe, act, wait_for, events), the optional fifth (see, the eyes), and the node shape every gamestruct door exposes.
nav_order: 2
---

# The contract

A door exposes exactly four primitives. A client that uses only these four can
operate the surface.

| primitive | signature | meaning |
|-----------|-----------|---------|
| `observe` | `() -> Snapshot` | the surface's state for this seat |
| `act` | `(handle, verb?, value?) -> Result` | do one thing, by stable handle |
| `wait_for` | `(predicate, timeoutMs) -> Outcome` | resolve when a condition holds, or time out honestly |
| `events` | `(sinceFrame) -> { frame, events[] }` | what changed while you were not looking |

A surface that can render pixels MAY add a fifth, **optional** primitive:

| primitive | signature | meaning |
|-----------|-----------|---------|
| `see` | `(opts?) -> Capture` | a visual frame, for an agent's own vision |

`see` returns a small descriptor (`{ ok, path?, url?, mime?, bytes?, width?,
height? }`) - never the pixel bytes; the frame stays on the host and the agent
reads the file itself. A surface with no renderer refuses `see` honestly
(`{ ok: false, reason: 'this surface has no eyes' }`) and advertises no `see`
tool - unless its capture answers a LABELED perception tree instead
(`{ ok: true, mode: 'structure', world: [...], ui: [...] }`, SPEC N39): a
headless server has a world and a UI but no pixels, so it names the handles
`act` accepts and says so. A client branches on `mode`. Register a capture
function to give a bridge eyes:

```js
bridge.onSee(async () => ({ path: '/captures/frame.png', width: 1280, height: 720 }))
bridge.canSee            // true
await bridge.see()       // { ok: true, path: '/captures/frame.png', ... }
```

That is SPEC rules N22-N24 (the eyes, v1.1). A `data:image/...;base64,...`
URL is a lawful descriptor too - a browser has no filesystem, so an in-page
canvas can have eyes - bounded at 2 MiB (N23). It must be a raster image:
`image/svg+xml` is refused, because an SVG is a document that carries script,
and so is a URL with leading, trailing or control whitespace, because a
browser strips it before parsing (`" javascript:"` is a script URL).

## Stable handles

An `act` names a **handle** - a stable id like `ui:start` or
`world:target:wolf_1`. Never a pixel, a rect, or a positional index. The whole
point is that the same handle works before and after a re-render, for the human
lane and the agent lane alike.

```js
import { mintHandle } from 'gamestruct'
mintHandle('ui', 'start')   // 'ui:start'
```

A surface that can only grow is not a live surface. When an entity leaves - an
enemy dies, a dialog closes, a row scrolls out of a virtualized list - remove
its handle and it leaves **both** lanes at once (the tab order and the tool
catalog are the same set):

```js
bridge.remove('world:target:wolf_1')   // -> 1 handle dropped, or 0 if already gone
```

The node's handlers and any parked approval go with it, a focus inside the
removed subtree moves to the nearest surviving ancestor, and the ring records
the disappearance - so `wait_for({ handle_absent: 'world:target:wolf_1' })`
resolves for a client that was watching. The root is the surface itself and
cannot be removed.

## Predicates

`wait_for` takes a field-match object. The core keys every door evaluates
(N34): `handle_present`, `handle_absent`, `text_contains`, `value_equals`,
`role_present`, `event`, `summary`, plus any shallow top-level field the
snapshot carries (`in_world: true`). `observe()` advertises the set in
`predicates`, so a client can see what the door knows instead of waiting out a
typo.

```js
await bridge.waitFor({ handle_present: 'ui:start' })
await bridge.waitFor({ value_equals: { handle: 'ui:volume', value: 75 } })
await bridge.waitFor({ event: 'approval' })
```

### What a wait costs

A door that can park a thread (the HTTP binding holds the request) pays for the
wait once. A door that cannot - an embedded boundary, a browser page, a
same-process bridge - can only poll, so N40 keeps the poll off the surface: the
wait observes once, then reads the host's **change mark** (one integer that
moves on every event) and re-observes only when it moves, with a 250 ms
**heartbeat** that re-observes anyway, because a value can drift without
emitting an event. Measured on a 300-row surface: 40 full snapshot rebuilds a
second became 4, and a 600 ms wait in a real page went from 25 observations to
4.

If you write your own binding, the host owes the wait exactly one thing - a
mark that is cheap to read and moves on every event:

```js
// host side: the mark is an integer, read without building a snapshot
const mark = () => world.revision()

// the embedded facade takes it as an optional callback; a host without one
// keeps the honest whole-surface poll
createFacade({ callbacks: { observe, act, events, revision: mark }, read, clear })
```

`lib/wait.mjs` exports the loop (`awaitSurface`) so a new binding inherits the
behaviour instead of re-deriving it.

## The approval gate

A consequential act can refuse with a token instead of running (N35). The world
decides which verbs are gated; the contract carries the shape.

```js
bridge.on('ui:trade', {
  activate: () => awaitingApproval({ token: 'a1', handle: 'ui:trade', summary: 'Trade 3 iron?' }),
})
bridge.act('ui:trade')   // { ok:false, reason:'awaiting approval', approval:{ token:'a1', ... } }
bridge.pending()         // [{ token:'a1', handle:'ui:trade', ... }]
bridge.approve('a1', { by: 'cairn' })   // -> an `approval` event both lanes read
```

## The node shape

```json
{
  id:          'ui:volume',     // stable handle, unique in the tree
  role:        'slider',        // ARIA-aligned role
  name:        'Volume',        // the accessible name
  value:       50,              // current value
  actions:     ['set_value'],   // the verbs this node accepts
  // selected?: boolean         // ARIA selected state (option/tab/listitem)
  min:         0,
  max:         100,
  parent:      'root',
  children:    [],
}
```

Interactive roles (`button link textbox checkbox radio slider switch combobox
menuitem tab listitem option`) must carry a non-empty `name` and at least one
action. Live roles (`status log alert`) announce on change. The structural
roles a live page already carries - `navigation main form table tablerow
tablecell listbox` - are part of the vocabulary too; a container is named by
an explicit source (`aria-label`, `aria-labelledby`, `alt`, `title`, a
`label[for]`), never by its own text.

## Honesty

Every refusal is a value, never a thrown exception and never a silent no-op:

```js
bridge.act('ui:nope')
// { ok: false, reason: 'no such handle: ui:nope' }
```

That is SPEC rule N21. A door that fails quietly is worse than one that fails
loudly - an agent cannot recover from silence.
