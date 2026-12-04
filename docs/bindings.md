---
permalink: bindings/
layout: default
title: Bindings
description: The HTTP, MCP, and embedded transport bindings - how the primitives (and the optional eyes) reach a runtime, and how auth fails closed.
nav_order: 5
---

# Bindings

A binding is **transport only**. It maps the primitives onto a wire and never
invents state.

## HTTP

| route | method | maps to |
|-------|--------|---------|
| `/observe` | GET | `observe()` |
| `/act` | POST `{id,verb?,value?}` | `act(...)` |
| `/wait_for` | POST `{predicate,timeoutMs}` | `waitFor(...)` (400 for an absent/non-object predicate) |
| `/events?since=N` | GET | `events(N)` |
| `/see?label=&full=` | GET or POST | `see(...)` (404 when the surface is blind) |
| `/health` | GET | liveness + `canSee` |

```js
import { bindings } from 'gamestruct'

const handle = bindings.http.createHandler(bridge, { token: process.env.DOOR_TOKEN })
// handle({ method, url, headers, body }) -> { status, headers, body }
```

The handler is runtime-agnostic: wire it to `node:http`, a Worker, or a test
harness. When a token is set, every route except `/health` fails closed with
`401` unless the request carries `Authorization: Bearer <token>`.

A `wait_for` predicate that crosses a wire is **data** (N28): a shallow
field-match object, or `{}` for "wait until the door is alive". A function
serializes to nothing, so a client refuses to send one and the door refuses an
absent/non-object predicate with `400` - it never reads the hole as `{}` and
resolves at once. `observe` and `/health` carry `canSee` (N29), so a remote
client knows whether to advertise the eye.

## MCP (JSON-RPC 2.0)

`initialize`, `tools/list`, `tools/call`, plus `observe`, `events`, and `see` as
direct methods. Protocol version `2024-11-05`.

```js
const mcp = bindings.mcp.createHandler(bridge)
await mcp({ id: 1, method: 'initialize' })
await mcp({ id: 2, method: 'tools/list' })     // carries each tool's inputSchema
await mcp({ id: 3, method: 'tools/call', params: { name: 'act__ui_3a_start', arguments: { verb: 'activate' } } })
await mcp({ id: 4, method: 'tools/call', params: { name: 'see', arguments: { label: 'boot' } } })
```

`tools/list` carries the full `inputSchema` so an MCP client auto-wires. A
surface with eyes lists a `see` tool; a blind surface does not. An unknown
method returns JSON-RPC error `-32601`. The handler is async (the eyes are).

### MCP over stdio (a running door)

An MCP client speaks JSON-RPC on stdin/stdout; a world's door speaks HTTP. The
stdio bridge joins them without adding semantics: every call delegates to the
SAME handler above, over a bridge rebuilt from the door's current snapshot.

```bash
gamestruct mcp --door http://127.0.0.1:3789 [--map-nodes <path|package>] [--token <t>]
```

A door that requires a bearer token takes it from `--token` or, better, from
`GAMESTRUCT_TOKEN`: an MCP server is long-lived, and argv is readable by every
user on the host (`ps`, `/proc/<pid>/cmdline`) for the whole session. The same
env var feeds `gamestruct audit --door`, which is the only way to run the a11y
gate against a door that answers `401` without one.

```js
import { createRemoteHandler, runStdio } from 'gamestruct/mcp-stdio'
import { DoorClient } from 'gamestruct/adapters/vant'

const client = new DoorClient({ url: 'http://127.0.0.1:3789' })
const answer = createRemoteHandler(client)({ id: 1, method: 'tools/list' })
await runStdio({ client })   // newline-delimited JSON-RPC on stdin/stdout
```

Messages are newline-delimited JSON. `initialize` answers without the door;
`events` is forwarded (the door owns the ring); a dead door or an unknown
method answers a JSON-RPC error, never a throw; a malformed line answers
`-32700` and the stream continues. Logs go to stderr, never stdout. SPEC
**N33** is the law.

## Embedded (the third binding)

A door in the SAME page or process as its client, behind a **language
boundary** that cannot marshal structured values: Godot's `JavaScriptBridge`,
Emscripten, a native addon, a Python C-extension. HTTP and MCP assume a
serializer at both ends; a boundary crossing has none, and it fails SILENTLY.

Three laws, live-verified on a wasm host at once:

1. a host callback **runs**, but its **return value never crosses back** (every
   type arrived as `null`);
2. a structured **argument** arrives as an **opaque foreign handle**, not a
   dictionary;
3. an object literal **containing** host callbacks does not survive the
   outbound marshal (it lands as `undefined`).

The receipt is re-runnable: `labs/godot-probe/` is a four-file Godot project
and `labs/qc-godot.mjs` exports it, serves it, and drives the shipped IIFE
facade through Godot's real `JavaScriptBridge` in Chromium - observe, act, a
value crossing in, an honest blind `see`, a silent host refused (never handed
back the last answer), and the next poll working. Eleven checks, one real
wasm boundary.

So the payload crosses as JSON **text**, the host **publishes** its JSON on a
side channel, and the facade is **built on the client side**. A callback runs
synchronously, so the facade reads the side channel back in the same turn.

```js
import { createDoor, createFacade } from 'gamestruct/embedded'

// HOST side (Godot, wasm, FFI): three primitives returning JSON strings.
const door = createDoor(bridge)
// publish door.observe() / door.act(json) / door.events(json) on your side
// channel from your host callbacks -- never return them.

// CLIENT side (the page, the brain): wrap the raw callbacks + a reader.
const facade = createFacade({
  callbacks: { observe, act, events, see },  // each (jsonString) => void; see is OPTIONAL
  read: () => window.__synAgentResult,       // YOUR side channel, injected
})
const snap = facade.observe()            // a parsed object
await facade.act('ui:start')             // JSON in, JSON published out
facade.canSee                            // true only when the host bound `see`
await facade.see({ label: 'menu' })      // the eyes: JSON in, a descriptor back
```

The eyes are optional here for the same reason they are everywhere: a surface
with no renderer must not pretend. A host that can capture binds a fourth
callback; one that cannot binds nothing, `facade.canSee` answers `false`, and
the facade refuses with `{ ok:false, reason: 'this surface has no eyes' }` -
before the client asks, not after. A capture crosses the same way as every
other primitive (JSON text in, JSON published out, decoded client-side), and a
host may return a promise when the capture has to render a frame. The
descriptor is the same shape either way, whether it carries a bounded `data:`
URL (N23) or inline bytes.

The side channel is **injected, never assumed** - naming a host's global in
the contract would bake one implementation into it. The reference client
accepts the facade directly, so a brain never learns which transport it is on:

```js
const client = new DoorClient({ embedded: facade })
await client.observe()      // identical code to a bridge or a remote url
```

A missing callback, a throwing callback, an empty publish, or unparseable text
is an honest `{ ok:false, reason }` refusal (N2/N21), never a throw into the
client's loop.

## Posture

- **identity** - a *seat* is one authenticated actor; a door must not let one
  seat act as another. Local dev may run an open loopback posture; any
  non-loopback bind must require a token.
- **the gate** - a door may mark verbs that need human sign-off (spend, trade,
  destroy). A gated verb parks, never silently executes.
