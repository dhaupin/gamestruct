# Synmergia integration review — what the world had to build, and what gamestruct should absorb

Reviewed 2026-12-02 against `dhaupin/synmergia@f2470df` (pin `2816773`, gamestruct
v1.5.1). The question: Synmergia is the first world and the hardest consumer; it
found the lane much harder than expected. Which of that difficulty is Synmergia's
domain, and which is gamestruct making the world do gamestruct's job?

Short answer: the world is carrying three things that belong to the contract —
the transport, the tree fold, and the packaging. The rest (seats, sign-off,
presence) is genuinely world-side, but two of those patterns are general enough
that every second world will reinvent them.

## What Synmergia actually built

| Piece | Where | Lines | What it is |
|---|---|---|---|
| HTTP door | `game/core/services/agent_door.gd` | 334 | a hand-rolled `TCPServer`: HTTP parsing, CORS, status mapping, bearer auth, a worker thread |
| Verb driver | `game/core/services/agent_driver.gd` | 852 | `observe/act/wait_for/events/see`, the frame ring, the queue, the predicates, `/coord` |
| A11y service | `game/core/services/a11y_service.gd` | 605 | scene-tree walk, focus order, `activate_by_id`, `set_value_by_id`, the `[A11Y]` dump |
| In-page hooks | `web_input_bridge.gd` + `agent-client.js` | — | `window.SynmergiaAgent` over the wasm boundary |
| Embedded bundle | `scripts/build_embedded_bundle.mjs` | 78 | derives `web/shared/gamestruct-embedded.js` from the installed package, plus a drift guard |
| Lane receipt | `scripts/verify_lane.mjs` | 82 | imports the package the way a brain would |

That is a complete second implementation of the lane's edges around a correct
core. The core (the four primitives, the handle law) is fine; the edges are the
cost.

## Findings

### 1. The world serves a flat action list; gamestruct rebuilds a different tree

`AgentDriver.observe()` returns `actions: [{id, kind, action, detail, ...}]`
(`agent_driver.gd:301`), a flat list of *actionable* rows. The gamestruct adapter
then invents the hierarchy it needs: a synthetic `world:player` group with stat
rows, `world:target`, `world:party`, `world:log`, and one flat `world:actions`
group holding every door handle (`lib/adapters/synmergia.mjs:120-210`).

So the world's real UI tree (the Godot Control hierarchy) is flattened, shipped,
and re-invented on the other side. The door handles are already path-shaped
(`ui:MainMenu/MenuButtons/StartButton`), so the hierarchy is recoverable — but
nobody recovers it, because the adapter was written to the snapshot shape rather
than to the handles.

### 2. The a11y walk drops everything that is not actionable

`A11yService._walk()` appends a control only when `_is_actionable(ctrl)` is true
(`a11y_service.gd:276`, filter at `:95`). A screen reader does not read only the
focusables: it reads the static labels, the health text, the chat log, the
descriptions. Those never enter the snapshot, so the human lane in-process is a
focus ring, and the agent lane gets the missing content only because the adapter
reconstructs it from structured `player/target/party` blocks — two different
descriptions of the same surface, which is exactly what gamestruct exists to
prevent.

### 3. The world owns the transport

`agent_door.gd` is 334 lines of HTTP that gamestruct's `bindings/http.mjs`
already implements — in JavaScript. A GDScript world cannot import it, so it
re-implements request parsing, CORS, status codes, auth and threading. Every
non-JS world will do the same. The protocol has one owner on paper; the
transport has one implementation per language in practice.

The same is true one layer up: the docs say "the MCP host owns transport, auth,
and lifecycle" (`docs/access/agents.md`), so every host that wants MCP writes a
Node sidecar around `DoorClient` + `createHandler`. Synmergia has not written it
yet; that is the next wall.

### 4. Every world invents its own predicate language

`AgentDriver._predicate_met()` (`agent_driver.gd:685`) implements
`in_world`, `player_dead`, `hp_below`, `action_present`, `action_absent`,
`target`, `event`. These are good predicates. They are also undiscoverable: a
brain cannot know which keys a door accepts, and the next world will invent
`is_dead`, `has_target`, `quest_active`. SPEC N3/N28 say a predicate is data but
never say *which* data.

### 5. The sign-off gate is a world extension with no shared vocabulary

`AgentCoordinator.delegate()` parks a gated verb as `pending_approval`
(`agent_coordinator.gd:135-155`), and `/coord` exposes `approve`/`reject`
(`agent_driver.gd:803`). The concept — a consequential act must not execute
until a human signs off — is general (trading, spending, destroying, publishing).
Today it is Synmergia-only, reached through a world-specific route, so Vant has
to know Synmergia to respect it.

### 6. The in-page surface has no eyes, and the contract makes that permanent

`docs/access/agents.md`: in-page `see()` refuses because a wasm capture writes
into the virtual filesystem the page cannot fetch. That is true for a file path.
It is not true for a canvas: `canvas.toDataURL()` is a URL, and N22-N24 already
say `see` returns a path **or a URL**. The spec has never said whether a `data:`
URL is a lawful descriptor, so the honest answer in the browser is "no eyes"
when it could be "here is the frame".

### 7. Packaging costs a bundler per world

`scripts/build_embedded_bundle.mjs` derives a plain-script copy of gamestruct's
ESM embedded binding, and `check:embedded` guards it against drift
(`AGENTS.md:1466-1476`). The guard is good; the work is duplicated in every
adopter that ships a page. A `gamestruct bundle-embedded --out <path>` verb would
make the derivation gamestruct's job and the guard a byte compare.

## What to absorb (ranked)

| # | Absorb | Where it lands | Status |
|---|---|---|---|
| 1 | **A rows → tree surface adapter.** A world supplies a flat row list (id, role/kind, name, value, description, actions, live, parent) plus `act`/`see`; gamestruct folds the hierarchy from the path handles, maps roles through a preset, builds the Bridge, and the lanes/audit/catalog fall out. | `lib/surface.mjs`, `lib/presets/godot.mjs`, SPEC **N32** | this commit |
| 2 | **The MCP stdio bridge over a door.** `gamestruct mcp --door <url> [--map-nodes <module>]` speaks JSON-RPC on stdin/stdout and forwards to a running door, so no host writes a sidecar. | `lib/mcp-stdio.mjs`, CLI, SPEC **N33** | this commit |
| 3 | **`gamestruct bundle-embedded`.** One verb derives the browser bundle the way the world's script does today, so the drift guard is a byte compare and the bundler is not copied per world. | CLI + `lib/bindings/embedded.mjs` | follow-up issue |
| 4 | **A standard predicate vocabulary.** Publish the predicate keys a door MUST support (`in_world`, `handle_present`, `value_equals`, `text_contains`, `event`, ...) and advertise the supported set in `observe()`; worlds keep their extras. | SPEC (N3 extension) | follow-up issue |
| 5 | **Approval as a first-class refusal.** A named `AWAITING_APPROVAL` refusal carrying a token, plus an `approval` event; a world's gate becomes a spec-shaped answer instead of a private route. | SPEC + `lib/roles.mjs` | follow-up issue |
| 6 | **A lawful `data:` URL for `see`.** Say a bounded `data:image/...;base64,...` descriptor is a URL (with a size ceiling), so a browser surface can have eyes without a server. | SPEC N22-N24 clarification | follow-up issue |
| 7 | **Wire the audit that already exists.** `gamestruct audit --door <url> --map-nodes <module>` grades a live door today (N31); Synmergia's CI should run it instead of a bespoke check. | Synmergia adoption | no code change |

## What stays Synmergia's

Seats, characters, the two-lane wall, presence, the AFK service, the account
model, the subaccount: those are world law, not lane law. The lane should carry
the *shape* of a gate (item 5) and the *shape* of a predicate (item 4), never the
policy.

## The adoption path (after items 1 and 2 land)

1. `A11yService.snapshot()` emits **rows**, not actions: drop the
   `_is_actionable` filter for the tree (keep it for the TAB order), add `role`
   (or `kind`), and let static controls through with `live: true` where they
   announce.
2. The door's `observe()` returns `rows` (or `nodes`) plus `focus` and
   `summary`; the player/target/party blocks stay for the HUD, but they are no
   longer the agent's only view of them.
3. `buildBridge` in the adapter becomes
   `buildSurface({ rows: snap.rows, act: doorCall, see: doorSee, roleMap: GODOT_KINDS })`.
   `doorNodes` stays for old snapshots.
4. The web companion runs `gamestruct mcp --door http://127.0.0.1:3789 --map-nodes node_modules/gamestruct/lib/adapters/synmergia.mjs` and the host needs no MCP code at all.
5. CI runs `gamestruct audit --door ... --map-nodes ...` and
   `npm run verify:lane`.
