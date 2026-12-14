# gamestruct — Specification v1

> The lane bridge. One semantic tree; two lanes: a **human lane** (assistive
> technology) and an **agent lane** (machine clients). Four primitives. MIT.
> Born in games; not a game contract - any surface with a door qualifies.

Status: **draft, implementation-backed.** The normative rules below are
executable — `lib/` implements them and `tests/` proves them. Where prose and
code disagree, the code is the bug.

**Revision history.** The spec revision is its own axis, decoupled from the
package semver (the family rule: a spec revision freezes the contract, a
package version moves with the code). v1 freezes rules N1-N21 against the
implementation `lib/` ships. Additive rows arrive as v1.x; a rule that changes
a conforming host's behavior is v2. **v1.1** adds the OPTIONAL fifth primitive
`see` (the eyes) as rules N22-N24 -- purely additive: a host that never
registers a capture function stays v1-conformant and simply refuses `see`.
**v1.2** adds the client transport posture as rules N25-N26: the reference
client's remote calls ride an injectable transport, and a refusal body crosses
the wire as data (N21 applies end to end). Purely additive to a door.
**v1.3** adds the third binding, EMBEDDED, as rule N27: a door in the same
page or process as its client, behind a language boundary (wasm, FFI, a native
addon) that cannot marshal structured values. The boundary carries JSON text
in and published JSON out, and the client facade is built on the client side.
Purely additive: a door that serves HTTP or MCP is unaffected.
**v1.4** completes the role vocabulary a live DOM already carries
(`navigation main form table tablerow tablecell listbox option`, plus a node's
`selected` state), adds the wire-honesty rules **N28** (a predicate that
crosses a transport is data) and **N29** (capabilities travel in `observe`),
and adds the audit's name laws as **N30**. Purely additive: a host that never
serves a remote client is unaffected.
**v1.5** takes the two jobs a world was doing by hand off its plate: **N32**
(a surface may be described as a flat ROW list; the fold into the tree is the
contract's job) and **N33** (the MCP transport over a running door adds no
semantics). It also refines **N8**: an explicit empty `actions` array is a
lawful read-only node. Purely additive: a host that already emits a tree, and
a host that already serves MCP in-process, are unaffected.
**v1.6** closes the gaps the first world hit: the shared predicate vocabulary
**N34** (which keys a `wait_for` may carry, advertised in `observe`), the
approval gate **N35** (a gated act refuses with a token; the decision is an
event), and a bounded `data:` URL in **N23**, so a browser surface can have
eyes without a filesystem. `gamestruct bundle-embedded` derives the
classic-script IIFE the embedded binding needs (N27, the tool). Purely
additive: a world that never gates a verb, and a surface that never captures,
are unaffected.
**v1.7** is the release the QC rounds produced. It adds two bounding rules
that a wire-facing door needed all along: **N36** (the HTTP binding refuses a
body over `MAX_BODY` and a `wait_for` over `MAX_WAIT_MS` by name, and never
leaves an unserializable result for the host to throw on) and **N37** (a ring
entry is bounded by SIZE, not only by count). It also tightens five existing
rules where the implementation was wrong, not merely thin: **N8** (a node that
declares no verbs is not focusable, so the tab order and the tool list are the
same set), **N13** (a tool name is a stable INJECTIVE function of the handle,
capped at MCP's 64 characters), **N14** (an ambiguous name is refused, never
resolved to an arbitrary node), **N24** (a capture event carries a summary,
never the pixels) and **N27** (an async act is refused at a synchronous
boundary, and the facade evaluates the shared predicate vocabulary). A host
whose handlers are synchronous, whose handles already slug distinctly, and
whose nodes that declare no verbs were never tabbed to is unaffected.
**v1.8** is the hardening round the second reading produced. It adds **N38**
(the two buffers that were unbounded: a stdio line and a client's response)
and **N39** (a blind surface may still perceive: a labeled perception tree
instead of pixels, so a headless world's eyes answer honestly), and tightens
seven existing rules where the code made a claim it did not keep:
**N9** (removal is TOTAL: a subtree's handlers and parked approvals go with
it), **N16** (the token compare is constant-time in its content), **N23** (a
boolean option that crossed a query string is a boolean, not the string
`"false"`), **N32** (a node LIST follows the same omitted-`actions` law the row
fold does), **N33** (a notification is never answered; `ping` is), **N37** (a
detail is bounded by KEY COUNT as well as by size) and the snapshot's
isolation (`observe` returns data, never a live window into the tree). A host
whose subtree removals were leaves, whose doors carried no token, and whose
nodes always declared their actions is unaffected.

**v1.9** closes one hole the security round found: **N23** said "an image"
and an `image/svg+xml` data URL answered that shape test while remaining a
scriptable document, so a capture could hand a client markup that executes in
its own origin. The rule now refuses a scriptable image type by name. Purely
restrictive: a host that captures raster images (png, jpeg, webp, gif, avif,
bmp) is conformant exactly as it was, and a host that never captures is
unaffected.

**v1.10** is the wait that stopped paying for a surface that did not change:
**N40** (a boundary `wait_for` polls the host's change mark and re-observes on
a heartbeat, instead of rebuilding the whole snapshot every 25 ms). Purely
additive: a host that offers no mark keeps the whole-surface poll it had, and
the answer shapes are unchanged.

---

## 1. Why this exists

A user interface that is accessible to a person using a screen reader and a
user interface that is accessible to a software agent are **the same
interface**. Both need the same four things:

1. a **semantic tree** of nodes that carry a *role*, an *accessible name*, a
   *value/state*, and the *actions* they accept;
2. **stable handles** — the same node is the same node across a re-render,
   before and after state changes;
3. a **linear traversal** (the focus order a switch or keyboard user walks,
   and the order a brain reads);
4. an **event stream** of what changed while nobody was looking (a live
   region announces; an agent polls).

Build those four once and the surface serves **both** audiences. This
document is that contract, kept small enough that any surface can implement a
door in an afternoon.

The name is literal: an app exposes a *door*; an agent brain is a *client*;
the shared vocabulary is the *bridgeworks*. Games are the first consumer, not
the boundary - the reference `webform` adapter builds the same tree from a
plain HTML form, and the `dom` adapter builds it from a live DOM subtree, which
is the generality receipt. The `tui` host renders the tree to a terminal, so
the human lane is not tied to a pointer or a screen at all.

## 2. Scope

gamestruct is **transport- and language-agnostic**. It defines:

- the **vocabulary** (roles, actions, node shape) — sec 4;
- the **four primitives** — sec 3;
- the **two lanes** and their outputs — sec 5, 6;
- the **bindings** (HTTP, MCP) — sec 7;
- the **posture** (auth, identity, the gate) — sec 8.

It does **not** define: rendering, the game loop, persistence, or any
particular game. A door implements the primitives; a client consumes them.
Nothing in the contract is game-specific - the same four primitives operate a
kiosk, a checkout, a dashboard, or a form (see `lib/adapters/webform.mjs` and
`lib/adapters/dom.mjs`).

## 3. The four primitives (NORMATIVE)

Every door exposes exactly these four operations. A door MAY expose more, but
a client that only uses these four MUST be able to operate the surface.

| Primitive | Signature | Meaning |
|-----------|-----------|---------|
| `observe` | `() -> Snapshot` | the current state of the surface for this seat |
| `act` | `(handle, verb?, value?) -> Result` | perform one action on one node |
| `wait_for` | `(predicate, timeoutMs) -> Outcome` | resolve when a condition holds, or time out honestly |
| `events` | `(sinceFrame) -> { frame, events[] }` | what happened since a cursor |

Rules:

- **N1** — `act` operates by **stable handle**, never by pixel, rect, or
  positional index.
- **N2** — `act` MUST refuse (not silently ignore) an unknown handle, a verb
  the node does not declare, and a disabled node. A refusal carries a
  human-readable `reason`.
- **N3** — `wait_for` MUST resolve with an honest timeout (`reason: "timeout"`)
  rather than hang or resolve falsely. A REFUSAL is not a state: an `observe`
  that answered `{ok:false, reason}` (a dead door, no driver, a dead hook) MUST
  NOT satisfy any predicate, including the empty predicate `{}` — otherwise
  `wait_for` resolves `ok:true` while the surface is not even running.
- **N4** — `events(sinceFrame)` MUST be an honest cursor: calling it twice with
  the same cursor returns the same events; the returned `frame` is monotonic.
- **N5** — `observe` MUST include the current focus handle and a summary.

### 3.1 The eyes (OPTIONAL, v1.1)

A surface whose host can render pixels (a game viewport, a browser page, a
canvas) MAY expose a fifth primitive:

| Primitive | Signature | Meaning |
|-----------|-----------|---------|
| `see` | `(opts?) -> Capture` | a visual frame of the surface, for an agent's own vision |

`Capture` is a small descriptor, never the pixel bytes:

```
{ ok, path?, url?, mime?, bytes?, width?, height?, ...meta }
```

- **N22 (honest blindness)** — a surface with no renderer MUST refuse `see`
  with `{ ok:false, reason }` (never a fake or empty image), and MUST NOT
  advertise a `see` tool in the agent lane. A surface that HAS eyes advertises
  exactly one `see` tool.
- **N23 (no pixels on the wire)** — `see` MUST return a locatable descriptor
  (at least a `path` or a `url`); the frame bytes stay on the host. The agent
  reads the file with its own vision. A capture that names neither is an
  honest failure. A `data:image/<type>;base64,<payload>` URL IS a lawful
  `url` (a browser surface has no filesystem), bounded at 2 MiB of encoded
  text; a non-image or oversized data URL MUST be refused by name, never
  truncated and never silently re-encoded. A SCRIPTABLE image type is not an
  image: an `image/svg+xml` capture is a document that carries script and
  event handlers, so it MUST be refused by name, exactly as a `javascript:`
  URL is -- following it would run the world's markup in the client's origin.
  A capture URL carries no whitespace of its own: a leading or trailing space,
  or any C0/DEL control character, MUST be refused rather than trimmed, because
  a browser strips it before parsing (`" javascript:"` is a script URL) and
  removes tabs and newlines inside a scheme (`"java\nscript:"` is one too). A boolean option that crossed a
  QUERY STRING MUST be parsed as a boolean: a query carries text, so
  `?full=false` is false, never a truthy `"false"`.
- **N24 (seeing is an event)** — a successful `see` MUST record an event on the
  ring, so the human lane's live region and the agent lane's cursor observe it
  rather than it being a silent side effect. The event carries a SUMMARY of the
  capture (mime, path, size, label), never the pixels: a `data:` payload can be
  2 MiB (N23) and the ring keeps 256 entries, so retaining payloads would cost
  half a gigabyte and re-serialize it on every `events` poll.
- **N39 (a blind surface may still perceive)** — a capture MAY answer a
  LABELED PERCEPTION TREE instead of pixels:
  `{ ok:true, mode:"structure", world?:[], ui?:[], ...counts }`. This is the
  honest answer of a headless server, which has a world and a UI but no
  renderer: it names the handles `act` accepts rather than inventing a frame.
  Such an answer MUST carry `mode:"structure"` and at least one list of
  entries, MUST NOT be stamped with an image `mime`, and satisfies N23's
  path-or-url requirement by that label alone. A client MUST branch on `mode`
  before treating the answer as an image. A capture that names neither pixels
  nor a labeled tree is still an honest failure.
- **N37 (the ring is bounded by SIZE, not only by count)** — a ring entry MUST
  be bounded (`RING_DETAIL_MAX`, 4096 characters of JSON). Over budget, an
  entry keeps its primitives, cuts a long string with a named marker
  (`…(<n> chars)`), summarizes nested values, and sets `_truncated: true` with
  the original `_length`. A ring bounded only by capacity is not bounded: 256
  entries of a 1 MiB value are 256 MiB, and every poll re-serializes them. The
  full value is always readable from `observe()`; the ring is the notification,
  not the store. The bound is by SIZE **and** by COUNT: a detail with thousands
  of short keys is cut at the same ceiling (the keys that did not fit are
  counted in `_dropped`), and a `__proto__` key is stored as data, never
  applied as a prototype.
- **N38 (the buffers are bounded)** — a stdio bridge MUST refuse a message
  line over its declared ceiling (`MAX_LINE`, 4 MiB) by name and keep the
  stream alive, and a remote client MUST refuse a response body over its
  declared ceiling (`MAX_RESPONSE`, 8 MiB) instead of buffering it. Both were
  unbounded strings: a client that streamed megabytes without a newline grew
  the bridge's buffer until the process died, and `res.json()` buffered
  whatever a door (or a hostile relay) sent. A bounded ring (N37) behind an
  unbounded transport is not bounded.
- **N29 (capabilities travel)** — `observe` MUST report whether the surface
  has eyes (`canSee: boolean`), and a remote client MUST NOT advertise a `see`
  tool for a door that reports it has none. This is N22 extended across a
  wire: a client cannot probe for an eye without capturing, so the door states
  it. A world door whose snapshot predates the field may be given an explicit
  capability by its operator; absent either, the client assumes no eyes.

**Reference implementation (the eyes).** The family's capture lane is
**eyestruct** (`spot`, `eyestruct-adapter@1`): one process per look, a PNG plus
an element map, candidate artifacts under `labs/.eyes-candidates/`. The
reference adapter is `lib/adapters/eyestruct.mjs` (`createSeeAdapter`): URL mode
delegates to `eyestruct spot --json`; a live session supplies its own frame (a
canvas whose state is not in its URL) and the adapter owns the artifact name,
the descriptor and the refusal. Both modes emit the same descriptor and the
same artifact shape, so a frame is interchangeable between the two lanes. An
image descriptor carries `mode:"image"` -- the discriminator N39 tells a client
to branch on, so an image never arrives as neither -- and a `provider` naming
the lane that took the frame (`eyestruct` for a spot, `session` for a host's
own capture, `engine` for a renderer that captures itself), because two frames
of one surface are otherwise indistinguishable by shape alone. A surface that
binds no adapter stays honestly blind (N22).

### 3.2 Predicates across a transport (v1.4)

`wait_for` takes a predicate. In-process that may be a function; across a wire
it cannot be. A function serializes to nothing, and a door that treats the
absent predicate as `{}` satisfies it at once -- the false success N3 forbids.

- **N28 (a predicate that crosses is data)** — a remote `wait_for` MUST carry
  a serializable predicate (a shallow field-match object, or the empty object
  meaning "wait until alive"). A client MUST refuse to send a function
  predicate it cannot serialize; a door MUST refuse an absent or non-object
  predicate rather than match it. The empty object stays lawful and still
  cannot be satisfied by a refusal snapshot (N3).

### 3.3 The predicate vocabulary (v1.6)

N28 says a predicate that crosses is DATA; it never said WHICH data, so every
world invented a language a brain could not discover.

- **N34 (the predicate vocabulary)** — a door that evaluates predicates MUST
  evaluate these keys over the snapshot it serves, and `observe()` MUST
  advertise the set it supports (`predicates: string[]`, N29):
  - `handle_present` / `handle_absent` — an exact stable handle;
  - `text_contains` — a case-insensitive substring of a node's `name` or `value`;
  - `value_equals` — `{ handle, value }`: the node's current value;
  - `role_present` — any node with that role;
  - `event` — an event of that `kind` (or `detail.event`) since the wait began;
  - `summary` — a field-match on `observe().summary`;
  - plus the shallow top-level field match N28 already allows.
  The advertisement covers the core keys and the SCALAR top-level fields: a
  non-scalar field (`nodes`, `meta`) is reference-compared, so it MUST NOT be
  advertised as a predicate (a key that can never be true is a lie).
  A world MAY add its own top-level fields (they travel in `observe()` and in
  the advertised list). A key that is neither core nor a field of the snapshot
  MUST never match: the wait times out honestly (N3), never resolves falsely.

`lib/predicates.mjs` is the reference (`evaluatePredicate`, `predicateKeys`,
`CORE_PREDICATES`).

### 3.4 The approval gate (v1.6)

A consequential act (spend, trade, destroy, publish) should not run until a
human signs off. The WORLD decides which verbs are gated; the contract carries
the shape.

- **N35 (approval is a refusal and an event)** — a gated act MUST refuse with
  `{ ok:false, reason:'awaiting approval', approval:{ token, verb?, handle?, summary? } }`
  (N21: a refusal is a value, never a throw and never a silent success). The
  token is REQUIRED; without one the human cannot decide, so a missing token
  is itself a refusal. The decision MUST land on the ring as an `approval`
  event carrying `{ token, decision:'approve'|'reject', by?, reason?,
  summary? }`, so both lanes observe it and
  `wait_for({ event:'approval' })` resolves on it (N34). PARKING MUST be a
  DIFFERENT event (`approval_parked`), so a client waiting for the decision is
  not woken by the request that is still pending. The DECISION SURFACE (the
  dialog a human clicks) belongs to the host: the contract carries the refusal
  and the event, so a host that shows its own gate stays conformant, and a
  bridge never invents a node for a decision it does not own.

`lib/approval.mjs` is the shape (`awaitingApproval`, `isAwaitingApproval`); the
bridge parks an approval refusal automatically, exposes `pending()`, and
`approve`/`reject` emit the decision event.

## 4. Vocabulary (NORMATIVE)

### 4.1 Node shape

```
{
  id:          string,     // a stable handle, unique in the tree
  role:        string,     // sec 4.2
  name:        string,     // the accessible name (what a screen reader says)
  value?:      any,        // current value (slider/textbox/progressbar)
  description?: string,    // supplementary text (alt text for images)
  actions:     string[],   // sec 4.3; the verbs this node accepts
  disabled?:   boolean,
  checked?:    boolean,    // checkbox/radio/switch
  selected?:   boolean,    // option/tab/listitem (ARIA selected state)
  expanded?:   boolean,    // disclosure
  min?:        number,     // slider/progressbar
  max?:        number,
  level?:      number,     // heading
  parent:      string|null,
  children:    string[],   // ordered; the traversal order
  meta?:       object      // host-specific, ignored by the bridge
}
```

### 4.2 Roles

ARIA-aligned. A door SHOULD use these; a door MAY add namespaced roles
(`mygame:ammo`) and a client MUST tolerate unknown roles (treat as `group`).

`group region list listitem menu menuitem dialog tablist tab tabpanel
separator heading text image navigation main form table tablerow tablecell
listbox option button link textbox checkbox radio slider switch combobox
progressbar status log alert`

The structural roles (`navigation main form table tablerow tablecell listbox`)
are the landmarks and containers a live DOM already carries; `option` is a
select's choice, interactive and selectable. A container is named by an
explicit source (`aria-label`, `aria-labelledby`, `alt`, `title`, a
`label[for]`), never by its own text, which is its content.

- **N6** — a node whose role is interactive (`button link textbox checkbox
  radio slider switch combobox menuitem tab listitem option`) MUST carry a
  non-empty accessible `name`.
- **N7** — a live role (`status log alert`) MUST announce on change;
  `alert` is assertive, `status`/`log` polite.

### 4.3 Actions

`activate focus set_value select expand collapse scroll`

- **N8** — an interactive node MUST declare at least one action (the default
  for its role, if the door names none). An EXPLICIT empty array is the one
  lawful exception: it says the node is described but not operable (a name in
  a read-only list), and `act` MUST refuse it (N2). Such a node MUST NOT be
  focusable: the human lane's tab order and the agent lane's tool list are the
  SAME set, so a declared-no-verbs node is a reading stop, never a dead tab
  stop. The audit MUST flag a dead CONTROL (a `button`, `link`, `textbox`,
  `checkbox`, `radio`, `slider`, `switch`, `combobox`, `menuitem` or `tab`
  that declares `[]`) and MUST NOT flag a lawful read-only `listitem` or
  `option`: a row in a list is described, not operated.
- **N9** — a node's `actions` is the *complete* set it accepts; `act` with
  any other verb is refused. A node list served over a wire follows the same
  law as the row fold (N32): an OMITTED `actions` is derived from the role, and
  only an explicit array (including `[]`) is honored verbatim. Removing a
  handle is TOTAL: it leaves both lanes at once, and its handlers and any
  parked approval for it or for a descendant MUST go with it.

### 4.4 The surface fold (rows)

A host does not have to emit a tree. Most native UI toolkits can cheaply
enumerate a flat list of what they expose, so a host MAY describe its surface
as ROWS:

```
{
  id,                     // required: the stable handle, unchanged
  role? | kind?,          // an explicit role, or the toolkit's kind
  name? | action? | label?,
  value?, description? | detail?, actions?,
  disabled?, live?, parent?,
  checked?, selected?, expanded?, min?, max?, level?, meta?
}
```

- **N32 (a surface may be described as rows)** — a conforming fold MUST
  preserve `id` unchanged (the handle law, N1); derive the parent from
  `parent` when stated, else from the PATH PREFIX of `id` (`ns:a/b/c` ->
  `ns:a/b` -> `ns:a`), else the root; let an explicit `role` win over `kind`,
  map a `kind` through the host's table, and treat an unmapped kind as a
  `button` while recording `meta.kindMapped: false` (a guess MUST be visible);
  derive an omitted `actions` from the role (N8) and honor an explicit array
  verbatim, including `[]`; promote a `live: true` row whose role is not live
  to `status` (N7); and skip a repeated handle (first wins) rather than refuse
  the whole surface. The fold MUST be order-independent: a real row always
  wins over a placeholder minted for its handle, and a parent cycle MUST leave
  every row reachable from the root (never silently orphaned). A missing
  ancestor MUST be minted as an UNNAMED `group` carrying `meta.synthetic` and
  `meta.segment`: the contract does not invent speech from an identifier. A
  row with no `name`/`action`/`label` MUST stay unnamed (N6 flags it), never
  fall back to its id. A fold built with no `act` is a READ-ONLY view: it MUST
  NOT declare verbs it cannot perform (a catalog that lies is worse than a
  catalog that is empty). The folded tree MUST be the tree the host would have
  emitted directly, so the lanes, the audit and the catalog are unchanged.

`lib/surface.mjs` is the reference fold (`rowsToTree`, `rowsToNodes`,
`buildSurface`, `bridgeFromNodes`); `lib/presets/godot.mjs` is the reference
Godot kind table. A host that already emits a tree never calls them.

## 5. The human lane (NORMATIVE output)

`render(bridge)` produces, for assistive technology:

```
{
  surface, focus,
  focusOrder: string[],   // interactive, non-disabled, traversal order
  nodes: [ { id, role, name, value?, description?, disabled?, focusable,
             actions, checked?, selected?, expanded?, live?, politeness? } ]
}
```

- **N10** — `focusOrder` MUST be the traversal order (depth-first, child
  order); a switch/keyboard user walks it top to bottom.
- **N11** — `a11yDump(bridge)` MUST render one line per node, in traversal
  order, so a surface can be *read* as text. This is the "is it describable
  at all" proof.
- **N12** — `audit(bridge)` MUST flag: an interactive node with no name, an
  interactive node with no action, and an image with no alt text. This is a
  gate (broken vs. working), not a taste score.
- **N30 (a name is speech)** — `audit` MUST also flag, on interactive nodes:
  a **glyph name** (one or two characters, unless a two-letter word, or only
  punctuation/symbols); a **placeholder name** matching the engine's generated
  pattern (`@Button@463/464`, `Button2`, `Label5`); and a **duplicate name**
  (two or more interactive nodes sharing one name with different handles),
  unless the exact pair of handles is named in the audit's allowlist. A
  duplicate failure MUST name the handle and its partner. A *stale* name
  (built before the value it reads) is not statically detectable; the
  duplicate check catches its most common symptom, several controls
  announcing one sentence.
- **N31 (one audit law over any wire)** — the reference CLI MUST ship an
  `audit` runner that applies N12/N30 to a running HTTP door (`--door`) and an
  embedded facade (`--embedded`), with no second checker. It MUST exit 0 on a
  clean surface, 1 on any audit failure (naming the handle), and 2 when the
  surface is unreachable or serves no nodes. A dead connection MUST NOT read
  as a passing audit.

## 6. The agent lane (NORMATIVE output)

`toolCatalog(bridge)` produces MCP-shaped tools, one per actionable node:

```
{ name, description, inputSchema: { properties: { verb: {enum}, value? } },
  _handle, _role, _actions }
```

- **N13** — there MUST be exactly one tool per actionable (non-disabled, has
  actions) node. The tool's `inputSchema.properties.verb.enum` MUST equal the
  node's `actions`. A tool NAME MUST be a stable, INJECTIVE function of the
  handle and at most 64 characters (an MCP client may reject a list over one
  long name). A sanitizer that maps two handles onto one name is a defect: a
  client asking for one control would act on the other.
- **N14** — `toolCall(bridge, name, args)` MUST dispatch onto the same `act`
  (and MUST refuse an ambiguous name rather than pick one)
  the human lane uses. There is no second code path.
- **N15** — `toolName(handle)` MUST be a deterministic, MCP-safe slug, so a
  client can round-trip a handle.

## 7. Bindings (NORMATIVE where implemented)

A binding is transport only; it never invents state.

### 7.1 HTTP

| Route | Method | Maps to |
|-------|--------|---------|
| `/observe` | GET | `observe()` |
| `/act` | POST `{id,verb?,value?}` | `act(...)` |
| `/wait_for` | POST `{predicate,timeoutMs}` | `waitFor(...)` (400 for an absent/non-object predicate, N28) |
| `/events?since=N` | GET | `events(N)` |
| `/see?label=&full=` | GET or POST | `see(...)` (404 when the surface is blind) |
| `/health` | GET | liveness + `canSee` (N29) |

- **N16** — when a token is configured, every route except `/health` MUST be
  refused with `401` unless the request carries it. Fail closed. The comparison
  MUST be constant-time in the token's CONTENT (the length cannot be hidden):
  a byte-at-a-time `===` lets a caller recover the secret by timing.
- **N36 (the wire is bounded)** — the HTTP binding MUST refuse a request body
  over its declared ceiling (`MAX_BODY`, 1 MiB) with `413`, and a `wait_for`
  over its declared ceiling (`MAX_WAIT_MS`, 60 s) with `400`, both by name: a
  wire client must not be able to pin a door's memory or its event loop. A
  result no serializer can carry MUST be refused by name (`500`), never left
  for the host to throw on - an unserializable body used to leave the request
  open with no response.

### 7.2 MCP (JSON-RPC 2.0)

`initialize`, `tools/list`, `tools/call`, plus `observe`/`events`/`see` as
direct methods. Protocol version `2024-11-05`.

- **N17** — `tools/list` MUST carry each tool's `inputSchema` (so an MCP
  client auto-wires with no bespoke code). A surface with eyes MUST include the
  `see` tool; a blind surface MUST NOT.
- **N18** — an unknown method MUST return JSON-RPC error `-32601`.

### 7.3 Embedded (the same page, behind a boundary)

The third binding. A door and its client in the SAME page or process, but
separated by a language boundary that **cannot marshal structured values** —
Godot's `JavaScriptBridge`, Emscripten, a native addon, a Python C-extension.
The wire bindings above assume a serializer at both ends; a boundary crossing
has none, and its failures are silent rather than loud. Live-verified on a
wasm host, all three at once:

- a host callback **runs**, but its **return value does not cross back** —
  every type (number, string, dictionary) arrived as `null`;
- a structured **argument** arrives as an **opaque foreign handle** (a JS
  object reached GDScript as a `JavaScriptObject`, never a `Dictionary`), so
  only primitives survive the inbound marshal;
- an object literal that **contains** host callbacks does not survive the
  outbound marshal at all — it landed as `undefined`.

So the binding's shape is: JSON **text** in, JSON **published** out, and the
client facade **built on the client side**. A callback runs synchronously, so
the facade reads the side channel back in the SAME turn — no await, no race.

- **N27 (the boundary carries text)** — an embedded door MUST exchange every
  payload as JSON **text** and MUST NOT rely on the host marshalling objects
  or on a callback's return value. A host callback MUST publish its result on
  a side channel (a global, a shared buffer, a native getter) that the client
  reads back; the client facade MUST be constructed on the client side, never
  handed across as a host-side object. A missing callback, a throwing
  callback, an empty publish, or unparseable text MUST be an honest
  `{ ok:false, reason }` refusal (N2/N21), never a throw into the client's
  loop.
  An ASYNC act handler MUST be refused by name at the boundary (a promise
  stringifies to `{}`, so a caller would read an empty object and believe a
  silent no-op). The client facade's `wait_for` MUST evaluate the SAME
  predicate vocabulary as every other door (N34), including `event` through
  the host's own `events` callback.
  A stateful side channel MUST be invalidated before each invoke, not
  compared after it: it holds the last publish until the next overwrites it,
  so a callback that dies without publishing would otherwise hand back the
  PREVIOUS result as a success that never happened. A value comparison cannot
  tell fresh from stale (two identical `observe` polls are legitimate); the
  host injects the invalidator as `clear`, and the facade calls it before
  every callback.

`lib/bindings/embedded.mjs` is the reference: `createDoor(bridge)` is the host
half (three primitives returning JSON strings, plus `see` when the surface has
eyes); `createFacade({ callbacks, read, clear })` is the client half (the
four primitives returning parsed objects, `wait_for` by polling the host's
change mark (N40), and an honest blind `see`). `gamestruct bundle-embedded --out <path>
[--check]` derives the classic-script IIFE a page needs (the client half only)
with a version banner and a deterministic body, so a host's drift guard is a
byte compare; it refuses module syntax it cannot carry rather than emitting a
bundle that silently lost a binding. `clear` is optional so a same-process host that
injects only `read` is unaffected, but a host behind a real boundary should
always supply it. The side channel is INJECTED, never assumed — naming a
host's global in the contract would bake one implementation into it. The
reference client (`DoorClient`) accepts an `embedded` facade and drives it
exactly like a `bridge` or a `url`, so a brain never learns which transport it
is on.

### 7.4 MCP over stdio (a running door)

An MCP client speaks JSON-RPC on stdin/stdout; a world's door speaks HTTP.
The bridge between them is a transport, and it adds no semantics:

- **N33 (the MCP transport adds no semantics)** — a stdio bridge MUST delegate
  every call to the SAME MCP handler the in-process binding uses (N17/N18),
  over a bridge rebuilt from the door's CURRENT snapshot; it MUST NOT serve a
  stale tree. `initialize` MUST answer without the door; `events` MUST be
  forwarded to the door (the door owns the ring, N4); a dead door or an
  unknown method MUST answer a JSON-RPC error, never a throw and never a
  silent success; a malformed line MUST answer `-32700` and the stream MUST
  continue. A JSON-RPC NOTIFICATION (a method, no `id`) MUST NOT be answered,
  and `ping` MUST answer an empty result. Messages are newline-delimited JSON;
  logs MUST NOT go to stdout.

`lib/mcp-stdio.mjs` is the reference (`createRemoteHandler`, `runStdio`), and
`gamestruct mcp --door <url> [--map-nodes <module>]` is the CLI that runs it.

### 7.5 Waiting at a boundary (N40)

`wait_for` is the one primitive whose cost a host pays continuously: an agent
that waits on a world polls for as long as the wait lasts. A door that can
park a thread (the HTTP binding holds the request) pays it once; a door that
cannot -- an embedded boundary, a browser page, a same-process bridge -- can
only poll, and polling the SURFACE is the expensive half. Every tick rebuilds
and re-serializes the whole snapshot (rows, actions, the world) to answer a
question that usually changed nothing: on a live globe, a 25 ms poll was
**40 full surface walks a second** while an agent waited.

- **N40 (a boundary wait polls a change mark, not the surface)** — a
  `wait_for` that cannot park a thread MUST observe the surface, then
  re-observe only when the host's **change mark** moves or when a bounded
  **heartbeat** expires. The mark MUST be cheap to read (an integer the host
  can answer without building a snapshot), MUST move on every event, and MUST
  be read BEFORE the observation it describes, so a change landing between the
  two costs one extra observation rather than being swallowed. A host that
  offers no mark MAY be polled whole (the pre-N40 behaviour), and a host with
  no cheap mark is not non-conformant for lacking one.
  The heartbeat is NORMATIVE, not an optimisation: a surface can mutate
  without emitting (a value drifting, a label rewritten by a timer), and such
  a change MUST still satisfy the predicate within the heartbeat. A wait that
  re-observes only on the mark is non-conformant.
  A throwing, absent or async mark MUST degrade to the whole-surface poll,
  never fail the wait (N21), and the wait's answer shapes MUST NOT change:
  `{ ok:true, frame, snapshot }` on success, `{ ok:false, reason:'timeout',
  snapshot }` on a timeout, `{ ok:false, reason:'the predicate threw: ...',
  snapshot }` on a throwing predicate.

`lib/wait.mjs` is the one owner of the loop (`awaitSurface`); the in-process
bridge marks with its ring's frame and the embedded facade marks with the
host's `revision` callback, normalized from a number, a numeric string, or a
tiny JSON object. A host behind a real boundary publishes the mark as
`{"rev": n}` on the same side channel as every other result (N27) -- the
reference `createDoor(bridge).revision()` does exactly that.

## 8. Posture (NORMATIVE)

- **N19 (identity)** — a *seat* is one authenticated actor. A door MUST NOT
  let one seat act as another. Local dev may run an open loopback posture;
  any non-loopback bind MUST require a token.
- **N20 (gate)** — a door MAY mark verbs that need human sign-off (spend,
  trade, destroy). A gated verb MUST park, not silently execute, and MUST be
  resolvable by an explicit approve/reject.
- **N21 (honesty)** — every refusal is a value (`{ ok:false, reason }`), never
  an exception thrown across the boundary and never a silent no-op.

### 8.1 The client transport (NORMATIVE for the reference client)

A remote door URL is an operator-supplied address. The reference client
(`lib/adapters/vant.mjs`, `DoorClient`) MUST route every remote call through an
injectable transport, so a host can interpose its own wall (SSRF/DNS-rebinding
refusal, circuit breaker, egress policy) without forking the client.

- **N25 (transport wall)** — the client MUST accept an injected fetch-shaped
  transport (defaulting to the global `fetch`). Every remote request MUST ride
  it. A host supplies its own; the default keeps the reference usable
  standalone and dependency-free.
- **N26 (refusal as data)** — when a response carries a gamestruct refusal
  body (`{ ok:false, reason }`) under a refusal status (`409` for a refused
  `act`, `408` for an honest `wait_for` timeout), the client MUST return that
  body verbatim. It MUST NOT collapse the door's own `reason` into a generic
  transport error. This is N21 carried across the wire.

## 9. Conformance

A door is **gamestruct-conformant** when it passes, at minimum:

- N1–N5 (primitives), N6–N9 (vocabulary), N10–N12 and N30 (human lane),
  N13–N15 (agent lane), N16–N18 (bindings), N19–N21 (posture). The eyes
  (N22–N24, N39) are OPTIONAL: a blind door is conformant without them; a door
  that claims eyes MUST satisfy all of them (N39 is the headless case: a
  labeled perception tree is an honest capture, a fake image never is). The client transport rules (N25–N26)
  bind the reference CLIENT, not a door; they are OPTIONAL for a door. The
  audit runner (N31) binds the reference CLI, not a door; it is OPTIONAL for
  a door. The embedded binding (N27) is OPTIONAL and additive: a door that
  serves HTTP or MCP is conformant without it; a door that claims an embedded
  binding MUST
  carry text across the boundary and publish, never return. The wire-honesty
  rules (N28–N29) bind a door that serves a remote client: `observe` carries
  `canSee`, and a remote `wait_for` predicate is data (an absent one is
  refused, never matched). The surface fold (N32) binds a host that describes
  its surface as rows instead of a tree: the folded tree MUST be the tree the
  host would have emitted directly. The stdio transport (N33) binds the
  reference CLI, not a door. The predicate vocabulary (N34) and the approval
  gate (N35) are OPTIONAL to claim, but a door that evaluates predicates MUST
  evaluate the core keys, and a door that gates a verb MUST answer the N35
  shape. The wire ceilings (N36), the ring's size bound (N37) and the buffer
  ceilings (N38) bind the reference bindings, ring and client, not a host's own
  door: a host that ships its own transport inherits them by copying, not by
  conformance. The boundary wait (N40) binds a door that polls a surface it
  cannot park on: it MUST re-observe on its heartbeat, and a host that offers
  no change mark is conformant with the whole-surface poll.

`gamestruct check` runs the reference battery; `gamestruct doctor` prints both
lanes' output for a demo surface and runs the a11y audit.

## 10. Adoption in one afternoon

1. Build a tree from your existing state (`Tree` + `add`).
2. Register a handler per actionable handle (`bridge.on(handle, { verb: fn })`).
3. Mount a binding (`bindings.http.createHandler(bridge, { token })`).
4. Run `human.audit(bridge)` in CI — fix what it flags.

You now serve screen readers and agents from one description. That is the
whole product.
