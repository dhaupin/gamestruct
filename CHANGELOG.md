# Changelog

All notable changes to gamestruct are recorded here. The format is based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project
adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Changed: the shell is coreforge 1.7.0, and its CLI reference moved to `shell-cli/`

- `coreforge update` took 1.6.0 -> 1.7.0. The shell's CLI reference no longer claims `cli/` - that path is this tree's own page - so it ships at `docs/shell-cli.md` (`shell-cli/`), and `docs/cli.md` links to it. The site's nav, index row, and inline links keep pointing at its own page.
- `docs/theme.md` took the shell's new wording; the site-side difference was a stale `version:` line, now this package's version.
- Receipts: `npm run check` green - battery, docs, packs conformance (10/10), `sync:check`.

### Changed: the shell is coreforge 1.5.1

- `coreforge update` took 1.1.6 -> 1.5.1 in one pass: the current docs shell, the resolved theme pack, `docs/assets/site.css` as the site's own seam, `docs/theme.md`, and the shell's CLI reference (the site's own `docs/cli.md` wins the `cli/` permalink).
- The 1.5 entry points import site-owned page registries that `update` cannot seed, so `web/src/pages/routes.jsx` (this site's eight routes), `pages/layout.jsx`, `pages/shell.jsx`, `pages/nav.js`, `pages/seo.js` and `web/src/pages.css` are authored here.
- `site.config.js` gains `profile`, `mount`, `layout`, `build`, `performance` and `theme.pack` at their documented defaults.
- Receipts: census `forked` -> `template`, `doctor` 23 gates 0 fails, build PASS, battery 37/37.

### 2026-12-05 - a wait polls the change mark, not the whole surface

- **`wait_for` rebuilt the entire snapshot 40 times a second while an agent
  waited.** A door that cannot park a thread (the embedded boundary, a browser
  page, a same-process bridge) can only poll, and the reference loop polled
  `observe()` every 25 ms. On a 300-row surface that is a 75 KB snapshot
  re-serialized 40 times a second (46 us each in-process, far more across a
  wasm boundary) to answer a question that had not changed. N40 makes the loop
  read the host's cheap **change mark** -- an integer that moves on every event
  -- and re-observe only when it moves, with a **heartbeat** (250 ms default)
  that re-observes anyway, because a surface can mutate without emitting. A
  host that offers no mark keeps the honest whole-surface poll, a throwing or
  async mark degrades to it, and the answer shapes are unchanged.
- `lib/wait.mjs` is the one owner of the loop (`awaitSurface`); the in-process
  `Bridge` marks with its ring's frame (1053x cheaper than `observe()` in the
  measurement above) and the embedded facade marks with an optional host
  `revision` callback, normalized from a number, a numeric string, or a tiny
  JSON object published on the same side channel as every other result.
  `tests/rules-v1_9.test.mjs` pins the edges with a driven clock: one
  observation per heartbeat when quiet, an immediate re-observe when the mark
  moves, the whole-surface poll when there is no mark, the heartbeat catching a
  silent change, and a throwing mark that never fails the wait.

## [1.7.1] - 2026-12-04

### 2026-12-04 - an image descriptor says it is an image, and who took it

- **the adapter's image descriptor carried neither `mode` nor `provider`.** N39
  tells a client to branch on `mode` before treating a `see` answer as an
  image, and the door has always answered `mode: "image"` - but the reference
  adapter's spot and session descriptors answered neither `image` nor
  `structure`, so a client that branches on `mode` read the family's own
  capture as neither one. `createSeeAdapter` now stamps `mode: "image"` on
  every capture it returns, and `provider` (`eyestruct` for a spot, `session`
  for a host's own capture, or whatever the host named) so two frames of one
  surface are distinguishable by shape alone. Found while moving a world's door
  and its browser rig onto the adapter: the two lanes were returning different
  shapes for the same artifact, which is the drift the adapter exists to stop.

## [1.7.0] - 2026-12-04

### 2026-12-04 - the terminal host can drive a real door

- **`gamestruct tui --door <url>`.** The terminal host rendered only the
  built-in demo, so a blind user on a text console could drive a toy and
  nothing else - the one lane the agent could reach but the human could not.
  It now renders the door's current surface through the same resolver as every
  other client (`nodes`, a `--map-nodes` fold, or a v1.5 `rows` fold), and
  `--token` / `--wait-for` / `--timeout` / `--name` come with it. A pipe
  prints one frame and exits 0; an unreachable door or a snapshot that
  describes nothing is exit 2 with a named reason.
- **a keypress over a wire is awaited.** `key()` returned the raw act result,
  so a door's promise read as `{ ok: false }` and the frame repainted before
  the door answered. It returns a result locally and a Promise of the same
  shape over a wire, and `run()` awaits either.
- **`run(refresh)`.** A bridge rebuilt from a door is a copy of the last
  snapshot, so `r` re-reads the door and an act re-reads on its own; the focus
  follows its handle when it survives.
- **enter on a fresh surface acts on the first control.** A new bridge starts
  focused on the root (a region) and a removal can leave the focus on a node
  that is gone; both made the first keypress a refusal.
- **the eyes over rows.** A rows door that reports `canSee` advertises the
  `see` tool in the client catalog as well as over JSON-RPC, and the call
  lands on the door's own `/see`.

### 2026-12-04 - the battery contract is checked before CI, not after

- **a new self-check went green locally and red in CI.** `labs/battery.json`
  is the committed contract the status emitter reconciles the live battery
  against: an unlisted check reads RED, because an unaccounted-for check is a
  silently-shrunk green. That reconcile ran only in the Cloudflare build, so
  adding a check without its contract line passed `npm test` and
  `npm run check` and failed the deploy. `tests/status.test.mjs` now runs the
  same rule locally: every live check is listed, every listed check is live,
  and no name appears twice.

### 2026-12-04 - the audit can read a rows door

- **`gamestruct audit --door` refused the better half of the surface.** A door
  that describes its surface as flat `rows` (SPEC N32, the v1.5 shape) was
  told "observe served no nodes", because the runner only looked at `nodes`
  and at the host's `--map-nodes` fold. `rows` is the ONLY description that
  carries the static labels, the progress bars and the live regions, so the
  gate could not audit the part of the surface a screen reader spends most of
  its time in. The runner now falls back to `rowsToNodes` (the same N32 fold
  every other client uses) and audits that; `nodes` still wins when a door
  serves both, and a `--map-nodes` fold still wins over `rows`. No rule moved
  and no host has to change: a door that serves `nodes` sees the identical
  report.
- **and the same hole was in the client and the MCP sidecar.** `catalog()`,
  `find()`, `pursueOne()` and `gamestruct mcp` each asked "what is this door's
  surface?" with their own hand-written ternary, and each answered a rows door
  with "no nodes". The question now has ONE answer,
  `surfaceNodes(snap, mapNodes)` in `lib/surface.mjs` (mapNodes fold, then
  `nodes`, then `rows` folded), and every caller asks it. An agent driving a
  rows door gets the same tools and the same handles the human lane audits.

### 2026-12-04 - --map-nodes takes a package specifier

- **the documented adapter was unreachable from the documented flag.**
  `--map-nodes` and `--embedded` resolved their value with
  `pathToFileURL(resolve(v))`, so `gamestruct/adapters/synmergia` -- a subpath
  export, and the module a world actually means -- was looked up as
  `./gamestruct/adapters/synmergia` and never found. Every host that used the
  flag had to write a one-line hop file (`export { doorNodes } from
  'gamestruct/adapters/synmergia'`) or spell out `node_modules/...`. The value
  is now a PATH when it exists or starts with `.`, `/` or `file:`, and a
  PACKAGE SPECIFIER otherwise, so both forms work and the old one is
  unchanged. No rule moved: the CLI gained a resolver, not a semantic.

### 2026-12-04 - the eyes refuse a scriptable image (SPEC v1.9, N23)

- **an svg capture is a document, not an image.** N23 accepted any
  `data:image/<type>;base64,` URL, so `data:image/svg+xml;base64,...` passed
  the "is it an image?" shape test -- and an SVG carries `<script>` and event
  handlers. A client that followed that capture ran the world's markup in its
  own origin, which is the same hazard the rule already refuses for a
  `javascript:` URL. The type is now checked: a scriptable image (`svg`,
  `svg+xml`, any case) is refused by name and the URL is never handed back.
  Raster captures (png, jpeg, webp, gif, avif, bmp) are unchanged, so a host
  that captures a real frame is conformant exactly as it was.
- **and whitespace cannot launder one.** The script-URL guard was a prefix
  test, so `" javascript:alert(1)"`, `"\njavascript:alert(1)"` and
  `"java\nscript:alert(1)"` all slipped past it -- a browser strips leading
  controls and removes tabs/newlines inside a scheme, so each of those is a
  live script URL. A capture URL that carries leading or trailing whitespace,
  or any C0/DEL character, is now refused by name instead of trimmed.

### 2026-12-04 - the audit can reach a door that asks for a token

- **`gamestruct audit --door` could not authenticate.** `runAudit` built its
  client without the door's bearer token, so a token-gated door answered `401`
  and the audit law (N30/N31) reported `2 unreachable` -- a gate that silently
  cannot run against the only doors that need a gate. The token is now carried
  through, `--token <t>` is a flag on `audit`, and both `audit` and `mcp` take
  it from `GAMESTRUCT_TOKEN` when the flag is absent.
- **the env var is the safer habit.** An MCP server is long-lived, so a token
  passed in argv stays readable by every user on the host (`ps`,
  `/proc/<pid>/cmdline`) for the whole session. The help and the docs now say
  so and show the env form first.
- **a flag with no value is a usage error.** `--token --name x` used to take
  `"--name"` as the token and then fail somewhere confusing; a value flag that
  is last, or followed by another known flag, now refuses by name with exit `2`.
- **the landing's `/what` description fits.** It was 166 characters, one over
  the prerender's 70-165 band, so every build printed an SEO warning. Trimmed
  to 162; `prestruct` now reports `0 failures, 0 warnings`.

## [1.6.0] - 2026-12-02

### 2026-12-02 - the last cut: the wire declares its verbs, the eyes borrow a page

- **a handle says what it takes.** The synmergia door now publishes `verbs` per
  action, and the adapter wires exactly those (N9) instead of guessing from the
  role: a handle that declares `set_value` gets it even when its role reads as a
  button. A door that predates the field keeps the role-derived fallback, and
  two tests pin both directions. This is the pair that made `act()` honest on
  the wire: `observe` advertises the verb set, `act` refuses a verb the handle
  cannot take, and a client no longer has to guess and hope.

### 2026-12-02 - the eyes can see a running page (eyestruct 1.4.0)

- **session mode is one implementation, not a callback you must write.** `see`
  shipped with two modes and only one of them worked out of the box: URL mode
  shelled `eyestruct spot`, while session mode demanded a `captureSession` the
  adopter had to author (the adapter carried the note "when eyestruct grows a
  session verb (dhaupin/eyestruct#121)"). eyestruct 1.4.0 grew it -
  `spot --session <ws-endpoint|cdp-url>` connects to a browser already showing
  the page, captures, and disconnects without closing it - so
  `gamestruct/adapters/eyestruct` now delegates session mode to the same
  `spot`: one capture implementation, two modes. `captureSession` stays as the
  override for a host holding its own page handle.
- **a host may bind its live page once.** `createSeeAdapter({ session })` makes
  every `see()` a live capture, so an agent's `see({ label })` sees the running
  game without ever naming an endpoint: the agent asks to see, the host knows
  where its browser is. The HTTP binding still forwards only `label`/`full`,
  so a remote caller cannot point the eyes at another browser.
- **an endpoint is an endpoint.** `session` is validated like the `url` is: a
  value starting with `-` (an argv flag) or a non-browser scheme
  (`file:`, `javascript:`) is refused by name before the tool runs, and the
  adapter reports the page eyestruct actually captured (`url`), not the
  endpoint it dialed.
- **agent time is a house rule.** `AGENTS.md` carries the maintainer policy
  near the top: stop when done, stop when stuck, spend budget on
  understanding, leave the trail. It is prose policy, not a battery check
  (railyard#125).

### 2026-12-02 - the hardening round: nine defects the second reading found

Every item here was read out of the source, confirmed with a probe against the
shipped code, then pinned in `tests/hardening.test.mjs` (18 tests). SPEC v1.8
records the contract side (N38, plus seven tightened rules).

- **removal was not total.** `Bridge.remove` pruned the tree FIRST and then
  asked `_isDescendant` about each handler — but a removed node has no parent
  chain left to walk, so every handler and every parked approval below the
  removed node leaked for the life of the surface (and `pending()` kept
  offering an approval that could only reach a dead node). The doomed set is
  now read before the prune (N9).
- **a node list lost its verbs.** `treeFromNodes` forced `actions: []` when a
  remote node omitted the field, while `rowsToTree` derived it from the role:
  the SAME surface was operable in-process and inert through a door. The list
  path now follows the fold's law (N9/N32).
- **the documented `rows: () => [...]` built an empty surface.** A thunk fell
  through `Array.isArray` into zero nodes. It is called now (N32).
- **`?full=false` meant true.** A query string carries text, so the HTTP
  binding forwarded the string `"false"` to the capture: an agent asking for
  the current view got the whole surface. Booleans are parsed (N23).
- **an MCP notification got a response.** `notifications/initialized` was
  answered with `id: null` and a method-not-found error; `ping` was not
  answered at all. The stdio loop filtered notifications itself, so only hosts
  that wire their own transport saw it (N33).
- **a snapshot was a window.** `observe()` handed back the live node objects
  and the live `meta`, so a consumer that wrote to `snap.nodes[0].name`
  corrupted the surface both lanes read. Snapshots are copies now — and the
  copy is a literal, because `Object.assign` per node cost 11 ms of a 20k-node
  poll against 1.9 ms.
- **the ring's bound was per-value, not per-detail.** 4000 short keys produced
  a 46 KB entry under a 4 KB ceiling; a `__proto__` key was applied as a
  prototype instead of stored. Both are closed (N37).
- **two buffers were unbounded.** A stdio line with no newline grew the
  bridge's string until the process died, and the client buffered whatever a
  door sent (`res.json()`). `MAX_LINE` (4 MiB) and `MAX_RESPONSE` (8 MiB)
  refuse by name and keep the session alive (N38).
- **two host values reached a dangerous sink.** The DOM adapter interpolated
  an `aria-labelledby` id into `querySelector('#' + id)` — `"a, body"` is a
  VALID selector that names the whole page — and the terminal host wrote node
  names to the terminal raw, so an escape sequence in a name cleared the
  screen. Ids are `CSS.escape`d and control characters never reach a frame.

### 2026-12-02 - the second pass: a lawful row is not a dead control, and a blind world can still perceive

- **the audit failed a correct world.** `listitem` was in the interactive set,
  so every read-only list row was reported as "declares no action" - the live
  Synmergia party list produced two failures on a world that is right, and N8
  (SPEC v1.5) explicitly calls an empty `actions` array lawful. The check now
  applies to CONTROLS only (`button link textbox checkbox radio slider switch
  combobox menuitem tab`), which is the dead-control case it exists for;
  `CONTROL_ROLES` and `isControlRole` are exported so a host can ask.
- **a headless world's eyes were thrown away.** The Synmergia door answers
  `see` with a labeled perception tree when there is no renderer
  (`mode: "structure"`, the same handles `act` takes), and gamestruct refused
  it for naming no path or url. **N39** makes that a lawful capture: labeled,
  carrying its entries, never stamped with an image mime, summarized on the
  ring by counts. A client branches on `mode` before treating an answer as a
  photograph.
- **the battery grew by six checks** (35 -> 41): removal totality, snapshot
  isolation, the audit split, the N36 ceilings, the wide ring detail, and the
  headless capture. `labs/battery.json` moved in the same commit.

Performance, measured on the same box: a 20k-node reverse-order node list
went from 30 s+ (quadratic) to 10 ms; the a11y dump of a 4000-deep tree from
194 ms to 12 ms; `observe` at 20k nodes from 8 ms to 7 ms *with* the snapshot
now copied. The rule-index guard (`tests/rules-index.test.mjs`, house rule 4)
was not in the `npm test` script at all; it is now.

### 2026-12-02 - round 8: a live surface can shrink, and the index is guarded

- **the tree could only grow.** `handle_absent` is a core predicate (N34), but
  the reference tree had no way to remove a node, so a dead enemy stayed in the
  catalog and the tab order forever, and `handle_absent` could only ever be
  satisfied by a handle that was never added. `Tree.remove(id)` drops a subtree
  and unlinks it; `Bridge.remove(handle)` takes it out of BOTH lanes, drops its
  handlers and parked approvals, moves a focus inside it to the nearest
  surviving ancestor, and records the disappearance on the ring.
- **house rule 4 is enforced now.** `tests/rules-index.test.mjs` fails when a
  rule number is not contiguous, is not named by any test, or is missing from
  the conformance index. It found 22 rules with no citation; the tests that
  cover them now name them.
- **the deployed Synmergia world was driven live.** `labs/qc-live-synmergia.mjs`
  unlocks the gate, boots the wasm client, reads `window.SynmergiaAgent`, and
  folds the real snapshot through the adapter: the tree, the a11y dump, the
  tool catalog and the audit all agree on the live surface, and the door's
  handles survive verbatim. The deployed driver is fail-closed, so `act`
  answered `{ok:false, reason:"agent driver disabled"}` - the honest refusal
  the spec asks for, on a production host.
- **the embedded binding is proven in Godot, not assumed.** `labs/godot-probe/`
  is a real Godot 4.4.1 web export (wasm, no threads) and `labs/qc-godot.mjs`
  drives the shipped IIFE facade through Godot's actual `JavaScriptBridge` in
  Chromium: 11 checks, including a value crossing INTO GDScript, a blind
  `see()` refused honestly, and a silent host refused rather than answered
  with the previous result.
- measured, not asserted: 1k nodes is 0.4 ms per `observe` and 1.3 ms per tool
  catalog; 64k nodes is 33 ms / 67 ms. A six-round soak (123k events, 1.8k
  captures) holds the JS heap flat at 5 MB, and the ring at 45 KB - the RSS
  creep is allocator page retention, not a leak. Bounding a small event costs
  ~1.6 us.

### 2026-12-02 - the release: 1.6.0 (SPEC v1.7)

- `gamestruct predicates [--json]` prints the `wait_for` vocabulary every
  conforming door evaluates (N34), so an adopter writing a predicate does not
  guess at a key name.
- the eyes adapter refuses a `see` url that is not http(s) by name, BEFORE it
  shells the capture tool: an agent-supplied url must never become an argv flag
  (`--output=...`) or a local read (`file:`). The artifact destination (`cwd`,
  `outDir`) and the encoding are the adapter's own, never a caller's - a
  caller could otherwise choose where the host writes a file.
- SPEC v1.7: the two bounding rules the QC rounds earned - N36 (the wire) and
  N37 (the ring by size) - plus tightenings of N8, N13, N14, N24 and N27.
- `docs/cli.md` documents `audit` and `predicates`; the 1.6.0 announcement
  post is in `docs/discussions/`.

### 2026-12-02 - the QC round: nine things the first pass got wrong

A pass that only proves the happy path is a press release. This round tried to
break every new surface; nine defects were real and are fixed here, each with
a regression test in `tests/qc-edges.test.mjs`.

- **The fold lost a real row whenever a child was listed before its parent**
  (`rowsToTree` minted the ancestor on the fly and then skipped the real row
  as a duplicate). It is now two-pass and order-independent: a real row always
  wins over a minted placeholder.
- **A parent cycle silently orphaned both rows** (unreachable from the root,
  so `list()`/`render`/`audit` never saw them). The cycle's entry now attaches
  to the root.
- **The fold invented names**: an unnamed row took its raw id (`ui:start`) as
  its accessible name, and a minted ancestor took its path segment
  (`MenuButtons`); the audit called both clean. Unnamed is now unnamed (N6
  flags it) and a minted ancestor carries `meta.synthetic`/`meta.segment`.
- **A prototype key became a role**: `kind: 'constructor'` found
  `Object.prototype.constructor` through the role map, and
  `defaultAction('constructor')` returned `Object`. Both are own-property
  lookups now.
- **A `waitFor` predicate that threw crashed the process** (a throw inside the
  `setTimeout` tick is uncaught) or rejected the wait. It is a named refusal
  now. An ASYNC predicate was worse: a promise is truthy, so it resolved
  `ok:true` before its own answer existed - a false success (N3). Promises are
  awaited.
- **An MCP notification got a reply.** `notifications/initialized` has no id;
  answering it with `id: null` makes some clients see a stray response. A
  notification is now silent (a malformed line is still `-32700`, a non-object
  `-32600`).
- **A world adapter that threw killed the stdio server**, and a door serving a
  duplicate node crashed it (`Tree` refuses a duplicate handle). The mapper is
  guarded and a node list now skips repeats (first wins), like the rows fold.
- **`buildSurface` without `act` advertised phantom tools** (verbs with no
  handler). A surface with no `act` is a read-only view now.
- **`pending()` handed out the store**, a decision event carried no `summary`,
  and the approval handler could rewrite the ring by mutating the detail it
  was handed. Copies and the summary are fixed. A `javascript:` `see` url is
  refused by name, and `bundle-embedded --out` to an unwritable path is a
  clean exit 2 instead of a stack trace.

Round 7 (the eyes under real bytes, the ring under real size):

- **The ring retained every capture.** A `data:` descriptor can be 2 MiB
  (N23) and the ring keeps 256 entries, so 256 `see` calls retained ~512 MiB,
  and every `events` poll re-serialized all of it onto the wire. A `see` event
  carries a SUMMARY now (mime, path, size, label), never the pixels - the
  caller still gets the full descriptor from the `see` response.
- **The ring was bounded by count, not by size.** A 900 KB `set_value` put 900
  KB into an event, so 256 of them were 230 MB. `RING_DETAIL_MAX` (4096 chars)
  bounds each entry: primitives survive, a long string is cut with a named
  marker (`…(900000 chars)`), nested values are summarized, and `_truncated` /
  `_length` say so. `observe()` remains the truth; the ring is the
  notification (N37).
- A `see` result now echoes the caller's `label` when the capture fn omits it,
  so the event is self-describing.

Verified with a REAL Chromium screenshot: the `data:` round-trip returns the
identical PNG bytes, and 257 captures retain 0.0 MiB in the ring.

Round 6 (the real thing: Chromium, the MCP SDK, load):

The first five rounds read the code and drove it in Node. This round ran it
where it actually lives, and found what fixtures cannot:

- **`DoorClient` could not talk to a door from a browser at all.** The default
  transport captured the global `fetch` unbound and called it off the instance,
  so every request died with "Failed to execute 'fetch' on 'Window': Illegal
  invocation". Node never notices; Chromium always does. The default is bound
  now, and the whole browser lane (observe / catalog / act / wait_for / events
  / see) runs.
- **The DOM adapter's name order was wrong**: a `placeholder` outranked a real
  `<label for>`, so a field read "you@example.com" where Chromium reads "Email
  address". The order is the accname order now (aria, native label, title,
  placeholder, text).
- **A table had no name**: its `<caption>` was ignored ("Prices" in Chromium).
- **A heading had no level**: `h2` now carries level 2 (aria-level still wins),
  so an agent sees the outline a screen reader navigates by.

Verified against Chromium's OWN computed accessibility tree (CDP): every named
control in the test page now matches on role and name, with no mismatches. The
official MCP SDK drives `gamestruct mcp` over stdio end to end (handshake, tool
list, `act`, `see`, an unknown tool as a refusal), and 460 parallel primitives
against one door hold (300 acts, 100 interleaved observes, 40 concurrent async
handlers, 20 waits; the ring stays monotonic and bounded, the tree stays
consistent, last write wins). The harnesses live in `labs/qc-*.mjs`; they need
playwright / the MCP SDK, so they are NOT part of `npm test`.

Round 5 (the client transport: a brain must not hang):

- **`DoorClient` had no timeout.** A door that accepted the connection and
  never answered hung `observe()` forever - fetch has no default budget. The
  client owns one now (`timeoutMs`, default 30 s; a `wait_for` gets its own
  budget that outlasts the door's ceiling) and refuses by name.
- **A 200 with no JSON body returned `null`**, so a brain could dereference
  null on a misconfigured door. It is a named refusal now.

Round 4 (the adapters: a page, a form, the reference world):

- **The DOM adapter adopted an invalid ARIA role.** `role="foobar"` became the
  node's role, so a `<button role="foobar">` lost its action (AT ignores an
  invalid role). An unknown role now falls back to the element's own semantics
  (a bare `<div role="banner">` keeps its structure).
- **`<input type="hidden">` became a textbox.** A hidden field is never exposed
  to assistive tech; it is not a node now.
- **A non-numeric `aria-valuenow` became `NaN`**, which serializes to `null`
  over the wire and silently erased the value. It stays text.
- **A WRAPPING `<label>` gave its field no name** - the most common form
  pattern there is. It is read through `closest('label')` now, and the audit is
  clean on a page that was already accessible.
- **A prototype key was a role in the form adapter and the Godot preset**
  (`type: 'constructor'` / `kind: 'constructor'` found `Object`). Own-property
  lookups now - the same defect class as the rows fold, in two more places.
- **The world adapter invented names** (`a.action || handle`) and dropped an
  action whose id was `0`. An unlabeled action stays unnamed (the audit flags
  it), and `0` is a handle. A circular object in an event payload no longer
  crashes the fold.

Round 3 (the wire, the tools, the tree, the embedded boundary):

- **A tool name was not injective.** `ui:a-b`, `ui:a b` and `ui:a/b` all became
  `act__ui__a__b`, so a client asking for "Space" acted on "Dash". Every
  non-alphanumeric is `_<hex>_` now (`ui:start` -> `act__ui_3a_start`), which is
  reversible, and a name over MCP's 64-char ceiling keeps a stable hash suffix
  instead of being rejected by the client.
- **`toolCall(bridge, name, null)` threw** (`args.verb` on null) instead of
  refusing. A JSON-RPC `arguments: null` is legal.
- **A malformed query escape (`?since=%zz`) took the route down**: an
  uncaught `URIError`. It is a bad query, not a crash.
- **The wire had no ceilings.** A 2 MiB body was parsed and a `wait_for` of
  `1e12` ms would hold the loop for years. `MAX_BODY` (1 MiB -> 413) and
  `MAX_WAIT_MS` (60 s -> 400) are refused by name now (N36).
- **A circular act result hung the request**: the binding answered 200 with a
  body the host could not stringify. It is a named 500 now; the stdio bridge
  answers `-32603` instead of killing the session.
- **A node with no verbs was focusable.** `actions: []` is a read-only node
  (N8), so it is not a tab stop: `focusable` and `focusOrder` now agree with
  the tool catalog, and the parity law is exact.
- **An async act over the embedded boundary returned `{}`.** A promise
  stringifies to an empty object, so the caller believed a silent no-op. It is
  a named refusal (N27). The facade's `wait_for` also evaluates the shared
  vocabulary now (`event` included, through the host's own `events`), and a
  throwing predicate is a refusal, not a rejection.
- **`Tree.walk` was recursive**: an 8000-deep path overflowed the stack and
  `observe()` threw. It is iterative and cycle-safe.
- **`bundle-embedded` would ship `import.meta` / a dynamic `import()`** into a
  classic script - a SyntaxError the moment it loaded. Both are refused.

Round 2 (consistency, usability, the whole lane):

- **The MCP bridge dropped the door's own scalar fields**, so `observe`
  through `gamestruct mcp` answered a different snapshot than the door's own
  HTTP and a world predicate (`in_world`, `scene`) had nothing to match. The
  door's scalars now travel with the rebuilt snapshot, and the advertisement
  follows them.
- **The syntax gate was a hardcoded file list** (`node --check a && ...`), so a
  new module could ship unchecked. It is `scripts/check-syntax.mjs` now: 50
  files, discovered, not listed.
- **`--help` went to stderr and an unknown verb printed the help silently.**
  Help goes to stdout with exit 0; an unknown verb names itself on stderr.
- **The data-URL tests and the two refusals cited N24** (an event) where the
  spec says N23 (no pixels on the wire). Renumbered everywhere.
- A cross-lane parity test now drives a folded door over real HTTP and proves
  the wire, the focus order and the tool catalog carry the SAME actionable
  set - the house rule, guarded rather than assumed.

### 2026-12-02 - the last four gaps the first world hit (SPEC v1.6, N34/N35/N23)

- **The predicate vocabulary (N34).** `lib/predicates.mjs` defines the keys a
  `wait_for` may carry (`handle_present`, `handle_absent`, `text_contains`,
  `value_equals`, `role_present`, `event`, `summary`, plus the shallow
  top-level field match N28 always allowed). `observe()` advertises the set in
  `predicates`, so a client can see what a door knows; a key that is neither
  core nor a snapshot field never matches, so a typo times out honestly (N3)
  instead of resolving falsely. `Bridge.waitFor` evaluates the core set,
  including `event` against the ring from the wait's own cursor.
- **The approval gate (N35).** `lib/approval.mjs` carries the refusal shape
  (`awaitingApproval({ token, verb, handle, summary })`); the bridge parks a
  gated refusal automatically (`pending()`), and `approve`/`reject` land an
  `approval` event both lanes read, so `wait_for({ event:'approval' })`
  resolves on the decision. Parking is a DIFFERENT event (`approval_parked`),
  so a waiting client is not woken by the request.
- **A bounded `data:` capture (N23).** `see` now accepts a
  `data:image/<type>;base64,<payload>` URL (a browser has no filesystem), at
  most 2 MiB of encoded text; a non-image or oversized data URL is refused by
  name, never truncated. An in-page canvas can have eyes.
- **`gamestruct bundle-embedded --out <path> [--check]` (N27, the tool).**
  `lib/bundle.mjs` derives the classic-script IIFE a page needs from the
  installed package with no dependencies and no bundler: deterministic output,
  a version banner, and an honest refusal for module syntax it cannot carry.
  A host's drift guard becomes a byte compare.

Tests: `tests/rules-v1_6.test.mjs` (the vocabulary, the gate, the data URL and
the bundle in a VM), four self-checks, and the battery entries.

### 2026-12-02 - the world stops carrying the contract (SPEC v1.5, N32/N33)

Synmergia, the first world, built the lane the hard way: 334 lines of hand-rolled
HTTP, a flat action list its adapter had to re-invent a tree from, and a per-host
MCP sidecar nobody had written yet. Two of those are the contract's job.

- **A surface can be described as rows (N32).** `lib/surface.mjs` folds a flat
  row list into the ONE tree: the handle survives unchanged, the hierarchy comes
  from the path prefix (`ui:MainMenu/MenuButtons/Start` nests under minted
  groups), a `kind` maps through a preset (`lib/presets/godot.mjs` is the Godot
  one), an omitted `actions` derives from the role, and `live: true` promotes a
  row to `status`. `buildSurface({ rows, act, see, roleMap })` returns a wired
  Bridge, so a world writes ONE function and both lanes, the audit and the
  catalog fall out.
- **MCP over stdio (N33).** `gamestruct mcp --door <url> [--map-nodes <module>]`
  serves a running door as an MCP server on stdin/stdout: every call delegates
  to the SAME handler, over a bridge rebuilt from the door's current snapshot;
  `events` is forwarded (the door owns the ring); a dead door is a named error,
  not a throw. No host writes a sidecar any more.
- **`act` may be async.** A handler that returns a promise now settles before
  the change event is recorded (and a rejection is a refusal), so a surface
  backed by a remote door reports the door's real answer. `toolCall` awaits it,
  and the HTTP binding awaits `/act` so the status is the SETTLED result.
- **N8 refined.** An explicit `actions: []` is a lawful read-only node (a name
  in a party list is described, not operable), and the tree honors it instead
  of injecting the role's default verb.

Tests: `tests/surface.test.mjs` (the fold, the parity, the async refusal),
`tests/mcp-stdio.test.mjs` (a real loopback door, the CLI, a world door via
`--map-nodes`), two self-checks, and the battery entries.

### 2026-12-02 - the a11y vocabulary and the honest wire (SPEC v1.4, N28/N29)

Three gaps that all read the same way: a surface or a transport said less than
it knew. Each fix is proven by a test that fails without it.

- **The DOM adapter named roles that did not exist.** `lib/adapters/dom.mjs`
  mapped `<nav>`, `<main>`, `<form>`, `<table>` and `<option>` to
  `ROLES.NAVIGATION/MAIN/FORM/TABLE/OPTION`, but `lib/roles.mjs` defined none of
  them, so those elements silently vanished from the tree - and every `<option>`
  with them, meaning a real `<select>` reached both lanes with no choices. The
  vocabulary now carries the landmarks and structure a live page already has
  (`navigation main form table tablerow tablecell listbox option`), and a node
  carries `selected`. An `option` is interactive (default verb `select`), so a
  select's choices are in the human focus order and in the agent catalog; the
  DOM adapter gives them their `value`/`selected` and keeps `<tr>`/`<td>`.
- **A container was named by its contents.** `nameFor` fell back to
  `textContent` for every element, so a `<select>` was named "Free Pro" and a
  `<table>` by all its cells. Container roles now take only an explicit name
  (`aria-label`, `aria-labelledby`, `alt`, `title`, `label[for]`); an unlabeled
  `<select>` is therefore correctly flagged by `audit` (N6) instead of
  masquerading as named. `_wire` now wires exactly the verbs a node declares.
- **A remote `wait_for` matched everything.** `DoorClient.waitFor` posted a
  function predicate, which serializes to nothing; the door read the absent
  predicate as `{}` and resolved `ok:true` at once - a false success on the one
  verb an agent uses to wait. A client now refuses a function predicate it
  cannot serialize, and the HTTP `/wait_for` route refuses an absent/non-object
  predicate with `400`. The empty object stays lawful ("wait until alive") and
  a refusal snapshot still cannot satisfy it (N3). SPEC **N28**.
- **A remote catalog advertised eyes the door lacked.** `DoorClient.catalog()`
  hardcoded `canSee: true`, so every remote door listed a `see` tool even when
  `/see` was a 404. `observe()` now reports `canSee` (and `/health` does too);
  the client reads it, with an explicit `canSee` override for a world door
  whose snapshot predates the field. SPEC **N29**.
- **The Synmergia normalizer saw only the action bar.** `doorNodes` (the remote
  `mapNodes` fold) built nodes from `actions[]` alone, so a brain over the wire
  could not see health, target, party or log - while the local `buildBridge`
  could. Both now call one `_populate`, so the two transports describe the same
  world by construction; a parity test pins the node ids.
- **`pursueOne` was blind on a world door.** The leisure move read `snap.nodes`
  directly, so on a door that serves its own snapshot (no `nodes`) it always
  answered "nothing to do here". It now folds through the same `mapNodes`
  normalizer `catalog()` and `find()` use.
- **The pack's role mirror could drift.** `packs/public/bridge-shapes` pins its
  own `INTERACTIVE_ROLES` so it never imports the library it grades, but
  nothing asserted the two sets were equal - the same silence that dropped
  `option` from the tree. The set is exported and a test compares it with
  `lib/roles.mjs`.

SPEC revision **v1.4** (additive). 12 new tests (101 pass), 4 new selfchecks
(26), `labs/battery.json` updated in the same commit. Each guard was checked
to bite: reverting the N28/N29 predicates (or the N29 capability read, or a
role from either set) turns its test red.

### 2026-12-02 - the eyes get one implementation (issue #52)

`see` was a primitive with no reference capture: every surface that wanted eyes
invented its own. It now has one adapter, and the family's capture lane
(eyestruct's `spot`) is the reference implementation (SPEC §3, the eyes).

`gamestruct/adapters/eyestruct` exports `createSeeAdapter({ spot,
captureSession })`, a `see(opts)` function for `new Bridge({ see })`:

- **URL mode** shells `eyestruct spot --json <url>` (the `spot` is injectable;
  the CLI is the default) and normalizes the receipt (`file`, `bytes`,
  `elementsMapped`, `exec`) to the N22-N24 descriptor.
- **Session mode** takes pixels from a live page - a canvas whose state is a
  journey, not a URL - and writes them under `labs/.eyes-candidates/` in
  eyestruct's own naming shape, so frames from either lane are interchangeable.
- **Honest refusals**: no adapter means `this surface has no eyes` and no `see`
  tool (N22); a missing eyestruct is `is not on PATH (npm i -D eyestruct), or
  inject a spot`; a blank frame crosses as `CAPTURE_TOO_SKELETAL`.

Zero dependencies: `spot` and `captureSession` are injected, so the package
never imports eyestruct. The no-root chrome bootstrap (playwright-core + apt
`--print-uris` + `dpkg -x` + `LD_LIBRARY_PATH`) and the offline bundle lane are
written down in the new `docs/ci.md`, beside the audit gate.

9 new tests (126 pass), 1 new selfcheck (29). A real 64x64 PNG fixture
(`tests/fixtures/eyes-frame.png`) pins the session lane, and a 3-byte frame
fails loudly as `CAPTURE_TOO_SKELETAL` - the same 1 KiB floor eyestruct keeps.

### 2026-12-02 - the audit grows teeth, and runs over a wire (issues #53, #54)

The audit was a gate with three checks, and a HUD with eleven glyph toggles and
two buttons both called "Say" passed it. It now has six, on by default:

- **`glyph-name`**: a name of one or two characters that is not a two-letter
  word, or only punctuation/symbols, fails. `P`, `*`, `$` are not speech.
- **`placeholder-name`**: `@Button@463/464`, `Button2`, `Label5` - the engine
  named it, not the author.
- **`duplicate-name`**: two interactive nodes sharing one name fail, each
  naming its partner. A deliberate pair is allowed only by naming both handles
  (`allowDuplicates: [['ui:a','ui:b']]`), never a pattern; a third twin cannot
  hide behind the pair.

A *stale* name (built before the value it reads) is not statically detectable;
`duplicate-name` catches its most common symptom, several controls announcing
one sentence. SPEC **N30**.

The law now runs over a wire. `gamestruct audit --door <url>` and `--embedded
<module>` apply the SAME `auditNodes` to a live surface, with `--json`,
`--wait-for`, `--map-nodes`, `--allow-duplicate`, and the exit-code contract
**0 clean / 1 failures / 2 unreachable** (SPEC **N31**). A dead connection can
never read as a passing audit. `packs/public/bridge-shapes` gains the two name
checks and an adversarial `hud/` fixture: a clean wire whose only defect is its
names, caught and named.

`.github/dependabot.yml` already carried the `github-actions` `update-types`
filter (issue #48), so that issue is closed as already fixed.

16 new tests (117 pass), 2 new selfchecks (28), `labs/battery.json` updated in
the same commit. Each guard was checked to bite: disabling the glyph/duplicate
predicates or forcing the runner to exit 0 turns its test red.

### 2026-11-03 - the npm parity gate lands on current trunk

The npm link surfaces already shipped here (docs header, docs nav, landing nav all
carried `https://www.npmjs.com/package/gamestruct`), but nothing held them: a rebrand
sweep or a footer rewrite could drop one and no gate would notice. This adds the test,
not the links.

- **`tests/npm-parity.test.mjs`**, wired into `npm test`. It names the three required
  surfaces explicitly (`docs/_layouts/default.html`, `docs/_data/nav.yml`,
  `site.config.js`) rather than accepting "any surface has a link" - a docs tree has
  several surfaces, and a gate satisfied by whichever one happens to carry the link
  cannot notice the one that lost it. Two lawful shapes: the literal, or the generated
  `{{ site.npm_url }}`.
- **Proven to bite, twice, and the first version did not.** The initial test used the
  family's usual "at least one hit" shape; retargeting a nav link to another URL still
  passed 5/5, so it proved nothing. Rewritten around a `parityProblem()` predicate with
  an explicit required list, and re-verified on real bytes: retargeting
  `docs/_data/nav.yml` now reds 2 tests, restoring it returns 6/6. A mutation fixture in
  the suite also asserts the predicate refuses a stripped surface and a wrong package
  name.
- **No version bump.** Repo surfaces, not the shipped package.

## [1.5.1] - 2026-11-21

### 2026-11-21 - a failure must never read as success (embedded, SPEC N3/N27)

Three defects in the embedded binding, all one class: a dead or degraded door
answered `ok:true`. Every one was reproduced before fixing, and every fix has a
regression test proven to fail without it.

- **The side channel is STATEFUL** (SPEC N27). `window.__synAgentResult` holds
  the last publish until the next one overwrites it, so a host callback that died
  without publishing (a throw, a collected `create_callback`, a capture that
  never rendered) left the PREVIOUS result sitting there and a naive read handed
  it back as fresh. `createFacade` now takes `opts.clear` and calls it BEFORE
  every invoke. Value comparison is wrong here: two identical `observe` polls are
  legitimate, so "same as last time" cannot tell fresh from stale.
- **`see()` was the one verb that skipped invalidation.** It is also the only
  primitive that may publish ASYNCHRONOUSLY (a capture renders a frame), so a
  dead capture returned the previous image. Fixed.
- **A REFUSAL is not a state** (SPEC N3). `matchesSnapshot` treated any snapshot
  as a state, so a `{ok:false, reason}` answer - a snapshot with NO fields -
  satisfied the EMPTY predicate `{}` (the key loop never runs) and `wait_for`
  resolved `ok:true` at once while the surface was not even running. It now
  short-circuits on `!snap || snap.ok === false`, and the `summary` sub-object is
  guarded the same way so a field-less snapshot cannot throw.

SPEC gains the N3 clause and the N27 stateful-channel clause.

## [1.5.0] - 2026-11-20

### 2026-11-17 - the third binding: EMBEDDED (SPEC v1.3, rule N27)

The contract defined two bindings, both wire-based (HTTP, MCP). Neither covers
a door in the SAME page or process as its client but separated by a **language
boundary** that cannot marshal structured values - Godot's `JavaScriptBridge`,
Emscripten, a native addon, a Python C-extension. That gap was found the hard
way: Synmergia's browser build could not expose `window.SynmergiaAgent` at all,
and the three failure modes only showed up live on wasm.

- **`lib/bindings/embedded.mjs`** (new, exported as `gamestruct/embedded`) -
  two halves, mirroring `http.createHandler`. `createDoor(bridge)` is the HOST
  side: the three primitives returning JSON **strings** (plus `see` when the
  surface has eyes), ready to be published on a side channel.
  `createFacade({ callbacks, read })` is the CLIENT side: raw host callbacks
  plus an injected reader -> the four primitives returning parsed objects,
  `waitFor` by polling `observe` (a boundary callback cannot park a host
  thread), and an honest blind `see`. Every failure (missing callback, throwing
  callback, empty publish, malformed JSON, no side channel) is a
  `{ ok:false, reason }` refusal, never a throw into the client's loop.
- **SPEC v1.3, rule N27 (the boundary carries text)** - the three laws, live-
  verified on a wasm host at once: a callback's return value does not cross
  back (it arrives `null`); a structured argument arrives as an opaque foreign
  handle; an object literal containing host callbacks does not survive the
  marshal (it lands `undefined`). So: JSON text in, JSON published out, facade
  built client-side. The side channel is INJECTED, never assumed - naming a
  host's global would bake one implementation into the contract. Additive and
  OPTIONAL: an HTTP/MCP door is unaffected.
- **`DoorClient` gains an `embedded` transport** (`lib/adapters/vant.mjs`) -
  `new DoorClient({ embedded: facade })` drives an embedded door with the SAME
  code that drives a `bridge` or a `url`, so a brain never learns which
  transport it is on (the promise N25 makes for remote, now held for embedded).
- **Tests** (`tests/bridgeworks.test.mjs`, 9 new cases) - including a boundary
  SIMULATOR that enforces all three laws, so a binding cannot pass by working
  in pure JS. Revert-checked: making the facade trust the callback's return
  value (the naive implementation) fails the suite.
- **Docs** - `docs/bindings.md` gains the embedded section with the three laws
  and the two-half example; `AGENTS.md` layout + SPEC revision line updated;
  two new `gamestruct check` self-checks.

## [1.4.0] - 2026-11-15

### 2026-11-15 - the packs surface lands (packstruct@1 parity with the family)

gamestruct was the only struct-family repo with no `packs/` directory: eyestruct,
poststruct, monoforge, crashtest, packstruct and memstruct all ship a
`packs/public/` of packstruct@1 packs in their npm tarballs and wire a
`lint:packs` lane. This cut closes the gap.

- **`lib/packs.mjs`** - the pack loader (packstruct SPEC v1). Zero-dependency
  (builtins only, so the "no runtime deps" law holds). It enforces the section-2
  manifest grammar AT LOAD - kebab name + dir match, `schemaVersion` 1, dotted
  version, non-empty description, a relative entry that exists PHYSICALLY inside
  the pack dir (a symlink escaping the pack refuses), a cross-pack name
  collision, a null default export - every refusal instant, one-line, and naming
  the pack (SPEC section 5). Exit ladder 0 clean / 1 violations / 2 usage.
  Exported as `gamestruct/packs`.
- **`packs/public/bridge-shapes/`** - the first pack, a `check`-profile pack
  over a captured door surface (`gamestruct-conformance.json`): every node
  carries a unique `ui:`/`world:` handle (N1), every interactive node is named
  and declares an action (N6/N8), the agent catalog carries exactly one tool per
  actionable with an `inputSchema` (N13/N17), and every refusal is an honest
  `{ ok:false, reason }` value (N21). It imports nothing from `lib/`, so an
  adopter proves conformance without pulling the library into its test lane. It
  ships its own `test/fixtures/` (clean -> PASSED, broken -> EXPLOITED, absent
  -> BOUNDED), declared as the manifest's `armedCoverage`.
- **The lanes.** `npm run packs` (the runner over `packs/public`),
  `npm run lint:packs` (`packstruct lint packs --deep`) and `npm run conform:packs`
  (`packstruct audit-conformance . --loader "node lib/packs.mjs {packs}"` - 10/10
  cases honored). `check` now runs all three. `packstruct@1.1.2` is an exact
  devDependency (the family companion-pin convention); the shipped library stays
  zero-dependency.
- **`packs/` ships in the tarball** (`package.json` files) - `packs/README.md`,
  the manifest, the entry and its fixtures. The release ladder is invoked with
  `--allowed packs/` (the family exemption eyestruct carries for the packs it
  ships), in both the offline `release-verify` test and the publish lane's verify
  job.
- **The status dialect now counts the packs.** `web/scripts/build-status.mjs`
  enumerates the committed manifests and censuses each entry's check count
  (the family-status@1 `packs:[{name, spec, profile, manifest, cases}]` row),
  refusing the status if a committed pack cannot be read or imported - the
  served dialect can no longer lag the pack tree. `docs/status.md` drops the
  stale "ships no packs yet".
- **CI installs hermetically** (`npm ci`) so the packs lane runs against the
  pinned linter, in both `test.yml` and the publish gate.

### 2026-11-13 - the release posts were invisible to the SEO pipeline (permalink shape)

Every `docs/discussions/announcing-vX.Y.Z.md` carried a dotted, slashless permalink (`permalink: discussions/announcing-vX.Y.Z`). Jekyll reads the `.0` as a file extension and emits the page EXTENSIONLESS on disk; freestruct's page scanner matches only `.html`/`.htm`, so the posts were invisible to the post-build layer - no sitemap `<loc>`, no og/canonical - though they served 200. The live sitemap listed none of them. The trailing-slash form (`discussions/announcing-vX.Y.Z/`) emits `<slug>/index.html` and is seen. The index is rebuilt: every row links the slash form, ordered newest first, and the stale "staged for the tag" markers are corrected against the registry. Two biting tests in `test/docs-post-permalinks.test.mjs`. Ported from eyestruct (the same bug, fixed there first).


### 2026-11-13 - the /web family matrix (React 19 + Vite 8, prestruct ^1.5.0)

The landing site moves onto the matrix prestruct 1.5.0 published: `react`/`react-dom` `^18.3.1 -> ^19.3.1`, `vite` `^5.4.0 -> ^8.3.7`, `@vitejs/plugin-react` `^4.3.1 -> ^6.3.0`, `prestruct` `^1.3.0 -> ^1.5.0`. The site bakes 8/8 pages with a clean audit on the new matrix.

- **vite 8 is rolldown-based.** `web/vite.config.js` carries `manualChunks` as a FUNCTION (the object form vite <=7 accepted is rejected) and drops `minify: 'esbuild'` (esbuild is unbundled; oxc is the default).
- **The web lane declares a Node floor** (`web/package.json` `engines.node >=20.19`, vite 8's floor). The repo's own battery still runs on Node 18/20; only the site build needs the newer floor.

No version bump; the repo's own landing site, not the shipped surface.


## [1.3.0] - 2026-11-12

### 2026-11-12 - the Dependabot flow lands (railyard#31)

`.github/dependabot.yml` now carries the family flow: a weekly (Monday) pass, grouped minor/patch updates in one pull request, majors alone, and the `github-actions` ecosystem so the SHA-pinned refs move without a hand-edit. npm directories `/web`. The config header names the family caveat - a tool whose output is committed as canon can have a "minor" release that changes the canon (the eyestruct 1.1.0 overlay case), so a bump arrives as a pull request that runs CI. The shape is proved and guarded on the parent (`dhaupin/creadev` PR #38; `dhaupin/railyard#31`). No version bump.

### 2026-11-12 - the island sees the whole family (interop)

The `/status` family island hand-types its sibling set (`web/src/components/FamilyStatusIsland.jsx`), and the set had drifted: this site listed seven members (through `gamestruct`), missing `memstruct` - both of which already serve `/status.json` on the family-status@1 dialect. So this page could not render them at all. The island now lists every other family member, and `web/public/_headers` `connect-src` gains the two origins (the reader half: CSP governs `fetch()` before CORS, so an origin the island fetches but the CSP omits is a dark row). The reader-clause guard stays green - it pins the island's `origin:` rows to the served CSP so the two cannot drift silently again.

Found in the family release-readiness pass; the full session (the CSP sweep, the vuln/pack pass, and the railyard ledger drifts) is receipted in the parent (`dhaupin/railyard`, `CHANGELOG.md` + `labs/TASKS.md`). No version bump.


### 2026-11-12 - the family status grid lights up (CSP connect-src)

Owner report: the `/status` family grid showed a row of "not serving the dialect (Failed to fetch)" for every sibling. **Root cause (measured, not guessed):** each sibling's `/status.json` answered `200` with `access-control-allow-origin: *`, so the server half was correct; the page's own `Content-Security-Policy` carried `connect-src 'self' https://cloudflareinsights.com`, which governs `fetch()` *before* any CORS header is consulted. The browser refused every cross-origin read and the island rendered the refusal as "Failed to fetch". Receipt: headless chromium on `/status` logged `Refused to connect because it violates the document's Content Security Policy` for each sibling.

- `web/public/_headers` - `connect-src` now lists the family member origins the island fetches (`web/src/components/FamilyStatusIsland.jsx`), self excluded. `tests/status.test.mjs` pins the subset, so the island's table and the served CSP can never drift apart silently again (a missing origin now fails by name).

### 2026-11-11 - the mobile nav fits the viewport

Owner report (mobile-first): the header overflowed the phone screen and the burger - the only menu control below 640px - sat off-screen. Measured at 390px (headless probe): `document.scrollWidth` 431 vs `clientWidth` 375, the burger at x=397..431. The right cluster (GitHub icon + paint-scheme select + theme switch + burger) needs ~200px against ~144px free after the wordmark, so the row could not shrink.

- `web/src/styles.css` (the 640px block) - the badge (decorative) hides first, the gaps tighten (`.nav-inner` 22->8px, `.nav-right` 8->4px), and the wordmark may shrink (`.brand { min-width: 0; overflow: hidden; white-space: nowrap }`) so the row always fits; the burger can never land off-screen. Every control is kept.
- Receipts: rebuilt web dist probed at 320/360/375/390/414px - no horizontal overflow at any width, burger on-screen, all controls present; `npm run check` green.

### 2026-11-11 - the thesis band lands on the content grid (mobile)

The thesis band - the accent-ruled pull-quote below the hero - rendered as a full-bleed bar on mobile: bold text, block edge-to-edge, no margin.

**Root cause (measured, not guessed).** The accent was a `border-left` on `.band.thesis .wrap`, and `.wrap` is content-box. Desktop centres a 960px `.wrap`, so the rule landed on the content grid by luck; on a narrow viewport `.wrap` fills the width, so its left border sat flush at the viewport edge (x=0) - a full-height 3px accent bar hugging the screen edge, with the text pushed in by the pad. Receipt: 390px headless screenshot; the accent-column scan found the rule at x=0,1,2.

**The fix (`web/src/styles.css`).** Two geometry rules keep the rule on the grid at every width:
- `.band.thesis { padding-left: 20px; padding-right: 20px; }` - the band carries the `.wrap` gutter on both sides, so the rule can never sit flush against the viewport edge on narrow screens. The band's full-bleed background is unaffected (padding sits inside the background box).
- `.band.thesis .wrap { border-left: 3px solid var(--accent); padding-left: 17px; }` - `3px border + 17px pad = the 20px gutter` every section's `.wrap` uses, so the band box is the same width as its siblings (the old 24px pad made it 7px wider).

**Receipts.** Rebuilt web; probe at 1280px: band `.wrap` on the section grid (`RULE ON GRID: true, BOX MATCH: true`). At 390px the accent rule sits inset (was flush at x=0), no horizontal overflow.

**Parity.** memstruct carried the identical defect (the lander CSS is the family shell); the same fix lands there. No version bump; the play contract is unchanged.

### 2026-11-03 - breadcrumbs on (engine + this site)

Google Search Console showed the family's properties under a breadcrumbs enhancement with 0 results. Recon split the fleet: the docs sites run freestruct (auto BreadcrumbList since 1.1.0); the product sites run prestruct, whose `buildJsonLd()` is site-wide by contract and could never emit a per-route trail. prestruct gained engine-level `breadcrumb: true` (injectMeta owns the route path), and this repo turned the discovery surface on in its configs.

- `scripts/sync-site.mjs` renders `breadcrumb: true` into `docs/freestruct.config.yml`; regenerated, sync:check PASS.
- `web/ssr.config.js` - `breadcrumb: true` (active once the prestruct engine feature ships).
- Receipts: docs config validates against the pinned engine; docs sync:check PASS where generated.
- No version bump; a discovery-surface opt-in.

### Added

- **`DoorClient` carries a `principal` (multi-agent doors).** A world that
  seats more than one body behind one door (synmergia's agent-play lane) names
  WHICH body a primitive drives with a `principal` (absent/'' = the local seat).
  `observe({ principal })` rides the door's own `?principal=` query and
  `act(id, verb, value, { principal })` rides a top-level `principal` on the
  `/act` body -- top-level because the door folds a dictionary `value` into its
  args, so a principal folded into `value` would be swallowed whenever `value`
  is a scalar. Remote-only: an in-process bridge has one seat, and every
  no-principal call keeps its byte-identical reference shape. Pin:
  `tests/bridgeworks.test.mjs` "DoorClient carries a principal on the remote
  wire".

## [1.2.1] - 2026-11-04

### Added

- **The landing is a real lander now (marketing homepage).** `web/src/pages/Home.jsx`
  grew from a hero into the full pitch: a thesis band ("one missing
  description"), *who it is for* (players who use assistive tech, agents,
  game devs, studios), *why it is needed* (the human/agent/both failure table),
  *what you get* (the four primitives + the eyes, both lanes, the bindings),
  *how it works* (the four-step adoption path), *auto a11y*, *why devs adopt it*
  (six cards), and the ecosystem proof (synmergia/vant/webform+dom), closing on
  a CTA band. New `.band` / `.chips` / `.section-title` styles ride the existing
  tokens (no hardcoded hex), so both themes and all three paint schemes carry it.
- **npm + docs links in the menus.** `site.config.js` nav gains `Docs` and
  `npm` (the header, sidebar, and footer all render the one vocabulary), and the
  docs rig gains an npm row in `docs/_data/nav.yml` plus an npm icon in the docs
  header beside GitHub.

### Changed

- **The landing route meta** (`site.config.js`) reads for the pitch
  ("one tree, two lanes, every player and agent") instead of the spec summary.
- **Stale runner note scrubbed.** `labs/TASKS.md` no longer says the family
  runners are "being reworked" - the parallel runner has long been live.

## [1.2.0] - 2026-11-10

### Added

- **The reference client's transport is injectable (issue #1, SPEC v1.2,
  N25–N26).** `DoorClient` accepts a `fetch` in its constructor and routes
  every remote call through it (default: global `fetch`), so a brain can
  interpose its own wall (SSRF/DNS-rebinding refusal, circuit breaker, egress
  policy) without forking the reference. SPEC v1.2 adds N25 (the transport
  wall) and N26 (a refusal body crosses the wire as data — N21 carried across
  the wire); the refusal-verbatim behavior was already correct and is now
  pinned by tests. Three new battery legs (bridgeworks 64 -> 67).

## [1.1.1] - 2026-11-10

### Added

- **The battery carries the eyestruct arm (issue #35).** `test.yml` gains an ARM-GATED row (pinned `eyestruct@1.1.0`, gated on `labs/.eyes/manifest.yml` existing) that runs the browserless, read-only `eyestruct gate` (exit 1 on unexplained visual drift). Canon stays CI-cut (eyestruct's own ratify lane); this battery only refuses drift, and an unseeded repo stays parked instead of fake-red.

### Fixed

- **Status-page check count.** `docs/status.md` and `web/src/pages/Status.jsx`
  said the selfcheck leg was "the same 17 checks `gamestruct check` runs";
  the battery has been 20 since the eyes landed (SPEC v1.1, N22-N24). The
  prose now reads "the same checks" (no hardcoded count), so it cannot
  drift again when a check is added.

## [1.1.0] - 2026-11-09

### Added

- **The eyes: `see()`, the OPTIONAL fifth primitive (SPEC v1.1, N22-N24).**
  A surface that can render pixels can now be *seen* by an agent. Register a
  capture function (`bridge.onSee(fn)`) and the bridge gains eyes: `see()`
  returns a small descriptor (`{ ok, path, url, mime, bytes, width, height }`)
  - a `path`/`url` to a frame the agent reads with its OWN vision, never the
  pixel bytes, so the wire stays small. A surface with no renderer refuses
  honestly (`{ ok:false, reason:'this surface has no eyes' }`) and advertises
  no `see` tool; a sighted surface advertises exactly one `see` tool and
  records a ring event so both lanes observe the capture.
  - **Bridge:** `onSee(fn)` / `canSee` / `see(opts)`.
  - **HTTP binding:** `GET|POST /see` (`{label, full}`) -> `see(...)`; `404`
    when the surface is blind.
  - **MCP binding:** the `see` tool in `tools/list`, a direct `see` method, and
    `tools/call { name: 'see' }`; the handler is now async (the eyes are).
  - **agent lane:** `toolCatalog` appends the `see` tool when `bridge.canSee`;
    `toolCall(bridge, 'see', ...)` dispatches onto `bridge.see()`.
  - **synmergia adapter:** pass a `see` sender and the bridge forwards the
    door's own `/see` verb; omit it and the world is honestly blind.
  - **vant adapter:** `DoorClient.see(opts)` - the brain's sight, local or
    remote.
  - Ten new test legs + four new self-checks (blind refusal, sighted capture,
    no-image refusal, throwing capture, HTTP 404/200, MCP tool + method, blind
    MCP error, adapter + client forwarding).

### Fixed

- **A remote catalog reads a WORLD door's own snapshot.** `DoorClient.catalog()`
  over the wire read `observe().nodes`, but a game door serves its own flat
  `actions[]` (a live world, not a serialized tree), so the catalog failed
  against the real Synmergia door -- the cross-repo drift the family carried
  forward. The synmergia adapter now exports `doorNodes(snapshot)`, the ONE
  normalizer that folds the door's wire shape into the SPEC node shape (reusing
  the same role mapping + verb affordance the local bridge build uses, so the
  two never drift), and `DoorClient` takes an optional `mapNodes` normalizer
  (`new DoorClient({ url, mapNodes: doorNodes })`). Omit it and a door that
  serves no `nodes` refuses honestly, as before. Verified live: the remote
  catalog reads the door's own `ui:` handles (including `set_value` on a text
  field) and advertises the `see` tool.

- **The Synmergia adapter wires `set_value`.** A settable control (text box,
  slider, combo, checkbox, switch) now advertises `set_value` and its handler
  forwards `{ id, verb: 'set_value', value }` to the door; everything else
  keeps advertising `activate`. Before this, a text field advertised
  `ACTIVATE`, so an agent driving a login form had no way to type -- the gap a
  live play-test caught (the door could press buttons but not fill a field).
  Companion door change: Synmergia's `A11yService` gained the value write and
  the driver now branches on the wire verb.

## [1.0.0] - 2026-11-09

### Added

- **The DOM adapter: `gamestruct/adapters/dom`.** `fromElement(el)` walks a
  live DOM subtree into the same tree the game and form adapters build,
  reading the attributes an accessible page already carries (`role`,
  `aria-*`, `alt`, `title`, `label[for]`) and falling back to the tag name
  and text. The receipt is sharper than the form's: a page that is already
  accessible to a screen reader is, with no extra markup, ALREADY a door an
  agent can drive. Zero dependencies (it duck-types the element interface, so
  it runs against a real DOM in a browser and a plain fixture in Node).

- **The TUI host: `gamestruct/hosts/tui`.** The human lane on a device with no
  pointer. `render(bridge)` draws the tree as a text frame; `key(bridge, k)`
  drives it (`tab` walks the focus order, `enter` runs the node's DEFAULT
  action, typing sets a value) using the SAME handles the agent lane uses. The
  new `gamestruct tui` command runs it; on a pipe it prints one frame and
  exits, so CI can read it.

- **Ten new test legs** (`tests/bridgeworks.test.mjs`, now 47): the DOM adapter
  (a real element -> both lanes; `label[for]` naming; `aria-hidden` pruned;
  ARIA role/name order; act routing) and the TUI host (text frame; tab order;
  `enter` runs the default action, incl. a slider's `set_value`; the status
  hint).

- **The generality receipt: `gamestruct/adapters/webform`.** A plain HTML form
  -> a gamestruct tree, with no game loop, player, or HP. It proves the
  contract is not a game contract - the same four primitives and the same two
  lanes operate a contact form, a kiosk, or a checkout. Field edits are local,
  the door call fires once at submit, and an invalid submit refuses by name +
  announces on the live region.

### Changed

- **Framing widened from "the game-agent lane bridge" to "the lane bridge."**
  Games are the first consumer, not the boundary. `SPEC.md` sec 1-2, the
  README pitch, and `site.config.js` now say so; the reference adapters are
  the world, the brain, and the non-game form.

- **The web brand badge now DERIVES from `package.json`** (`site.config.js`
  imports it and sets `badge: 'v' + pkg.version`), closing the last hand-copied
  version surface - the header can no longer drift on a cut. `tests/version-truth.mjs`
  gained the badge-derivation leg that refuses a literal.
- **Attribution corrected to `Cairn @ Creadev.org`** (the synmergia brain
  byline) across the site config, README, and docs. The maker line flows from
  `site.config.js` into all three footers.
- **A live `https://creadev.org` backlink is present in all three footers** -
  the web footer (`Footer.jsx`), the docs footer (`docs/_layouts/default.html`),
  and the README license line.
- **README** carries the version-pinned H1 (the family convention) and a
  `DEPLOY.md` link.

- **The Synmergia adapter is pinned to the REAL door, not an invented shape.**
  `lib/adapters/synmergia.mjs` now maps the door's actual `observe()` snapshot
  (player / target / party / actions / events) and reuses the door's own
  handles (`ui:<path>` / `world:<id>`) UNCHANGED, so `act(handle)` forwards the
  exact string the door's `activate_by_id` matches. Five legs pin it.

- **The ecosystem split is now explicit.** gamestruct owns the generic lane
  (primitives, tree, profiles, HTTP + MCP bindings, adapters, hosts); a world
  owns its door; a brain owns its client. The worked example is the Synmergia
  door's debloat: it dropped its hand-rolled MCP JSON-RPC + tool catalog
  (`/call`, `/tools`, `/mcp/exec`) and now serves only the four primitives plus
  its own `/coord` extension. The protocol layer has ONE owner.

## [0.9.0] - 2026-11-09

The first publishable cut: the bridgeworks library, the spec, the two
reference adapters, the landing + docs surfaces, and the family release
ladder. 0.9.x is the manual npm lane (DEPLOY.md); 1.0.0 flips to OIDC trusted
publishing, which `publish.yml` gates for.

### Added

- **The contract** (`SPEC.md`, spec revision v1): four primitives
  (`observe`/`act`/`wait_for`/`events`), the node shape, two lanes, bindings,
  and posture. Rules N1-N21. The spec revision is its own axis, decoupled from
  the package semver.
- **`lib/roles.mjs`** - the ARIA-aligned role + action vocabulary.
- **`lib/tree.mjs`** - the semantic tree, stable handles, traversal, lookup.
- **`lib/events.mjs`** - the bounded event ring (announce/change/focus) with an
  honest cursor.
- **`lib/bridge.mjs`** - the door: tree + ring + handlers, the four primitives.
- **`lib/profiles/human.mjs`** - the human lane: `render`, `a11yDump`, `audit`.
- **`lib/profiles/agent.mjs`** - the agent lane: `toolCatalog`, `affordances`,
  `toolCall`.
- **`lib/bindings/http.mjs`** - the HTTP door, fail-closed token auth.
- **`lib/bindings/mcp.mjs`** - the MCP door (JSON-RPC 2.0).
- **`lib/adapters/synmergia.mjs`** - the reference WORLD adapter.
- **`lib/adapters/vant.mjs`** - the reference BRAIN adapter.
- **`bin/gamestruct.mjs`** - the CLI: `check` (self-checks) and `doctor` (both
  lanes + the a11y audit on a demo surface).
- **The release ladder** (the family shape): `scripts/release-notes.cjs`
  (extracts the GH release body from the changelog), `scripts/verify-release.cjs`
  (the post-publish trust ladder), and `scripts/ship-from-download.cjs` (the
  phone publish lane). `.github/workflows/publish.yml` drives
  tag -> publish -> release -> verify, with the offline pack ladder
  (`tests/release-verify.test.cjs`) running on every push as a standing receipt.
- **`labs/battery.json`** - the committed contract for the bridgeworks'
  self-check battery (`gamestruct-battery@1`). The status emitter reconciles
  the live run against it: a check that silently disappears reads RED, never a
  smaller green.
- **`web/scripts/build-status.mjs`** - the `family-status@1` emitter. Runs the
  self-checks at web-build time and writes `web/public/status.json` (generated,
  gitignored - regeneration is the freshness). Wired into `npm run build`.
- **`web/src/components/FamilyStatusIsland.jsx`** + **`web/src/pages/Status.jsx`**
  - the `/status` surface: reads every family member's served `/status.json`
  live, no server, no guessed numbers.
- **Docs pages** - `start.md`, `why.md`, `what.md`, `about.md`, `status.md`
  (the `family-status@1` dialect), and `search.md` (Pagefind). The docs nav is
  regrouped (Start / The two lanes / Reference / Surfaces).
- **Web pages** - `/start`, `/why`, `/what`, `/about`, `/status`, each with
  route meta and prerendered HTML.
- **`DEPLOY.md`** - the release runbook (the manual 0.9.x lane, the OIDC flip,
  the phone lane, the landing + docs hosting contracts).

### Changed

- **`package.json` is THE single version truth.** `lib/version.mjs` derives
  `VERSION` from it, the bin answers `--version` by reading it, the MCP handler
  defaults to it, and the web rig carries no version field of its own.
  `tests/version-truth.mjs` refuses any surface that drifts.
- The tarball ships `bin/` + `lib/` + `SPEC.md` + `LICENSE` only (the family
  pack law forbids `docs/`, `tests/`, and the other tree dirs from a runtime
  tarball).
- Docs brought to the family voice: hyphen-only (no em/en dashes), every code
  fence tagged, and index links made root-absolute (`relative_url`).
- `.gitignore` (root + `web/`) carries the family docs block; generated
  `status.json` is ignored.

### The idea

A UI accessible to a human with assistive technology and a UI accessible to a
machine agent need the same four things. gamestruct builds those once and
serves both. The accessibility win is real for people; the agent win falls out
of the same work.

## [0.1.0] - 2026-11-09

The scaffold: the spec, the bridgeworks library, and the two reference
adapters (the pre-release tree; superseded by 0.9.0).

### Added

- **The contract** (`SPEC.md`): four primitives, the node shape, two lanes,
  bindings, and posture.
- **`lib/`** - roles, tree, events, bridge, the human + agent profiles, the
  HTTP + MCP bindings, and the synmergia (world) + vant (brain) adapters.
- **`bin/gamestruct.mjs`** - `check` and `doctor`.
- **`tests/bridgeworks.test.mjs`** - 31 assertions over the tree, both lanes,
  both bindings, and the two adapters.
- **`web/`** - the landing site (prestruct + Vite + React), driven by
  `site.config.js`; prerendered, with sitemap + `llms.txt` and a clean SEO
  audit.
- **`docs/`** - the Jekyll docs rig (rendered at docs.creadev.org/gamestruct).
- **`scripts/sync-site.mjs`** - generates `docs/_config.yml`,
  `docs/freestruct.config.yml`, and the web public files (`robots.txt`,
  `site.webmanifest`) from `site.config.js`; `--check` gates drift.
- **CI** - `test.yml` (the battery + the web build + the Jekyll docs build),
  `docs-deploy.yml` (thin caller of the freestruct docs lane), and
  `staging-ff-sync.yml` (fast-forward staging to main after a promotion).
