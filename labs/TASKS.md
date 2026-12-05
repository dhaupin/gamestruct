# gamestruct - session log

Operational history. Stable conventions live in `AGENTS.md`; the normative
contract lives in `SPEC.md`.

## 2026-12-05 -- the wait stops paying for a surface that did not change (N40)

The recurring theme across the bindings was that `wait_for` had four owners and
one of them was expensive. A door that cannot park a thread -- the embedded
boundary, a browser page, a same-process bridge -- can only poll, and every
poll rebuilt the whole snapshot: on a 300-row surface that is 75 KB
re-serialized 40 times a second (46 us in-process, plus the boundary crossing
and the JSON encode on a wasm host) to answer a question that had not changed.

- **N40 (SPEC v1.10)**: observe once, then read the host's cheap change mark
  and re-observe only when it moves -- with a 250 ms heartbeat that re-observes
  anyway, because a surface can mutate without emitting (a value drifting, a
  label rewritten by a timer) and that change must still land. A host with no
  mark keeps the honest whole-surface poll; a throwing or async mark degrades
  to it; the answer shapes are unchanged.
- **`lib/wait.mjs` is the one owner** (`awaitSurface`). `Bridge.waitFor` marks
  with its ring frame; `bindings/embedded.mjs`'s facade marks with an optional
  host `revision` callback, normalized from a number, a numeric string, or a
  tiny JSON object -- and it accepts the value either returned by the callback
  or published on the side channel (the N27 shape every other verb uses).
  `createDoor(bridge).revision()` answers `{"rev": n}`.
- **Measured, not asserted**: 1053x cheaper than `observe()` in-process (0.04
  us vs 46 us); the same 600 ms wait in the real synmergia page (real bundle +
  real `agent-client.js`, a fake host behind the boundary) went from 25 full
  observes to 4, with 25 cheap mark reads and no latency change.
- **`tests/rules-v1_9.test.mjs`** drives a fake clock so the edges are exact:
  one observation per heartbeat when quiet, an immediate re-observe when the
  mark moves, the whole-surface poll with no mark, the heartbeat catching a
  silent change, a throwing mark that never fails the wait, and both mark
  shapes.
- **Found on the way**: synmergia's committed embedded bundle's banner named
  gamestruct **1.6.0** while its pin was 1.7.1, so `build:embedded --check`
  failed. The derived body was byte-identical (diffed after stripping the
  banner) -- the facade has not changed since 1.6.0 -- but the banner is a
  version claim, and the guard is a byte compare. Regenerated from the pin
  and committed there.

**Gates.** 279 + 37 pass, `npm run check` 42 checks + packs 10/10.

## 2026-12-04 -- an image descriptor says it is an image, and who took it (1.7.1)

Synmergia's #171 asked for one capture lane: the door's frame and the browser
rig's frame should be the same artifact. Doing that swap found the adapter
answering `{ ok, mime, path, url, bytes, width, height }` with **no `mode`** -
and SPEC N39 tells a client to branch on `mode` before treating a `see` answer
as an image. The door always answered `mode: "image"`; the adapter answered
neither image nor structure, so the family's own frame was unlabelled to a
client that follows the spec. Nothing broke only because every client so far
checked `path`/`url` first.

`createSeeAdapter` now stamps `mode: "image"` on every capture and a
`provider` naming the lane that took it: `eyestruct` for a spot, `session` for a
host's own capture (or whatever the host named). SPEC's reference paragraph says
both, and three assertions in `tests/eyes-adapter.test.mjs` pin them - including
that a host capture is not labelled `eyestruct`.

Released 1.7.1 through the OIDC ladder: publish -> release -> verify, all green.
Synmergia pins `^1.7.1` and its `test:see-parity` refuses a second pin drifting.
## 2026-12-04 - 1.7.0: the human lane gets a door, and the release ships

The two seams the rows work left open, then the cut.

**The terminal host could only drive a toy.** `gamestruct tui` rendered and drove
the built-in demo. `--door <url>` builds the frame from the door's current
snapshot through `surfaceNodes` (nodes, a `--map-nodes` fold, or a rows fold),
with `--token`/`--wait-for`/`--timeout`/`--name`; a pipe prints one frame and
exits 0, an unreadable door is exit 2. Three defects surfaced on the way and each
was fixed rather than papered over: `key()` read a door's promise as `{ok:false}`
and repainted before the answer (it now returns a Promise over a wire and the
local path stays synchronous), `run()` had no way to re-observe (it takes
`refresh`; `r` and every act re-read, focus follows its handle), and enter on a
fresh surface refused because a new bridge starts focused on the root region (it
now falls to the first control).

**The eyes over rows.** A rows door that reports `canSee` advertises `see` in the
client catalog as well as over JSON-RPC; the call lands on the door's own `/see`.

**Receipts.** `tests/tui-remote.test.mjs` drives the published binary against a
live stub door: rows, nodes, a world door through the package-specifier adapter,
unreachable, no surface, and a keypress that waits for the door. Suite 264 + 37,
battery 42.

**The cut.** 1.7.0 - `package.json` + README H1 + CHANGELOG + the announcement
post in one commit, tagged, and the OIDC ladder ran publish -> release -> verify
green (npm `latest` = 1.7.0, GH release with the served tarball).

**Then synmergia #282.** The pin moved from a github commit to `^1.7.0`, the
`scripts/gamestruct_door_nodes.mjs` hop was deleted (`--map-nodes
gamestruct/adapters/synmergia` now resolves), the embedded bundle was regenerated
and `bun.lock` followed. All 11 checks green - the one godot failure on the way
was the corpse-drop playthrough, which passes on re-run.

## 2026-12-04 - the rows door becomes auditable and agent-drivable

Found while landing the synmergia lane PR (#282 there): the world's door serves the
v1.5 `rows` shape, and every gamestruct consumer that asked "what is this door's
surface?" answered with its own hand-written ternary -- `mapNodes ? mapNodes(snap) :
snap.nodes` -- so a rows door was "no nodes" to the audit, to `gamestruct mcp`, and
to the client's `catalog`/`find`/`pursueOne`. The synmergia hop file that worked
around it was a symptom, not a fix.

**One resolver.** `surfaceNodes(snap, mapNodes)` in `lib/surface.mjs` answers in the
order mapNodes fold, SPEC `nodes`, `rows` folded with `rowsToNodes` (N32), and null
when the snapshot describes no surface. Five call sites now ask it. No rule moved:
a door that serves `nodes` gets the identical report and tool list as before.

**The flag takes the module the docs name.** `--map-nodes` and `--embedded` resolved
with `pathToFileURL(resolve(v))`, so `gamestruct/adapters/synmergia` (a subpath
export) was looked up as `./gamestruct/adapters/synmergia`. A value is now a path
when it exists or starts with `.`, `/` or `file:`, a package specifier otherwise.

**Guarded.** Rows-door legs in the audit runner (clean, glyph, folded), in the MCP
sidecar (tools/list + observe + see), in the client (find/catalog/pursueOne), a
`surfaceNodes` precedence test, and a self-check that the fold drives both lanes.

Left for the next cut: no version bump, no release. synmergia's hop file
(`scripts/gamestruct_door_nodes.mjs`) still exists because its pin is 1.6.0; it can
go once a release carries `surfaceNodes`.

## 2026-11-03 - clone refreshed to v1.5.1, and the parity gate lands

The workspace clone had drifted: `feat/npm-parity-links` was based on `6e22129`, 2231
lines and several releases behind `origin/main` (`73a7844`, v1.5.1). That is why
`check-npm-tracking --live` reported the ledger's tree 1.3.0 against the registry's
1.5.1 - a stale checkout, not a ledger bug.

**Refreshed.** Fetched, then rebuilt the branch on `origin/main` rather than rebasing
the stale one: the old commit carried only four files, and three of them (CHANGELOG,
TASKS, package.json wiring) had moved on upstream. Porting forward beat merging a
2231-line reversal.

**What was actually missing.** Nothing on the surfaces - `origin/main` already links
npm in the docs header, the docs nav, and `site.config.js`. What was missing was the
test. Ported `tests/npm-parity.test.mjs` and wired it into `npm test`.

**The first port did not bite, which is the point of checking.** It used the family's
"at least one surface has a link" shape. Retargeting `docs/_data/nav.yml` to a
non-npm URL still passed 5/5, because other surfaces satisfied the check - a gate that
cannot see the surface that broke. Rewritten around a `parityProblem()` predicate over
an explicit `REQUIRED` list, then re-verified on real bytes: retargeting the nav now
reds 2 tests, restore returns 6/6. Mutation fixtures in the suite cover a stripped
surface and a wrong package name.

**Receipts.** `npm test` 90/90 + 37/37 pass; `npm run check` exit 0 (after
`npm install` - the fresh checkout had no `packstruct`, so `lint:packs` exited 127
until the dependency was installed). No version bump: repo surfaces, not the package.

## 2026-11-11 - the thesis band lands on the content grid (mobile)

Owner report (via the family sweep): the thesis band - the accent-ruled pull-quote below the hero - read as a full-bleed bar on mobile. Bold text, block edge-to-edge, no margin, "might be missing a css parent container." Owner is mobile-first.

**Root cause (measured).** The accent was a `border-left` on `.band.thesis .wrap`, and `.wrap` is content-box. Desktop centres a 960px `.wrap`, so the rule landed on the grid by luck; a narrow `.wrap` fills the width, so its left border sat flush at x=0 - a full-height 3px accent bar on the screen edge. Receipt: 390px headless screenshot; accent-column scan found the rule at x=0,1,2.

**Fix (`web/src/styles.css`).** `.band.thesis { padding-left/right: 20px }` gives the band the gutter (rule can never reach the edge; the full-bleed background is untouched since padding is inside the background box), and `.band.thesis .wrap { padding-left: 17px }` keeps `3px border + 17px pad = 20px`, so the band box stays the same width as every section.

**Receipts.** Probe at 1280px: band `.wrap` on the section grid (`RULE ON GRID: true, BOX MATCH: true`); 390px rule inset (was x=0), no horizontal overflow.

**Parity.** memstruct carried the identical defect (the lander CSS is the family shell); the same fix lands there.

## 2026-11-04 - the marketing lander + npm in the menus (1.2.1 cut)

Session context: the owner asked for a real lander homepage on `/web` - "go
wild", market it, show how to set it up, what it does, why it matters for
players AND agents, why devs should adopt it, auto a11y - plus npm links in the
web and docs menus. Also: scrub the stale runner note (the parallel runner
has long been live; done, in both gamestruct and synmergia).

Shipped:

- **The lander** (`web/src/pages/Home.jsx`): a hero ("One tree. Two lanes.
  Every player, every agent.") over a thesis band, *who it is for* (4 cards:
  players who use assistive tech, agents, game devs, studios), *why it is
  needed* (a 3-row failure table: human lane / agent lane / both), *what you
  get* (the four primitives + the eyes, both lanes, the bindings), *how it
  works* (a 4-step adoption path + a full code block), *auto a11y*, *why devs
  adopt it* (6 cards), and the ecosystem proof (synmergia/vant/webform+dom),
  closing on a CTA band. New `.band` / `.chips` / `.section-title` styles ride
  the existing tokens (no hardcoded hex), so both themes and all three paint
  schemes carry it.
- **npm + docs in the menus**: `site.config.js` nav gains `Docs` + `npm` (the
  header/sidebar/footer all render the one vocabulary); `docs/_data/nav.yml`
  gains an npm row in Surfaces; `docs/_layouts/default.html` gains an npm icon
  beside GitHub. The landing route meta now reads for the pitch.
- **The 1.2.1 cut**: CHANGELOG `[Unreleased]` -> `[1.2.1]`, `npm version
  patch`, README H1 -> `# gamestruct 1.2.1`, `docs/discussions/announcing-v1.2.1.md`
  + the index row.

Gates: `npm test` 67/0 + 29/0, `npm run check` 20 checks OK, `web build` 8/8
pages + SEO audit clean.

## 2026-11-10 - issue #1: the client transport wall (SPEC v1.2), and the 1.2.0 cut

Session context: gamestruct's one open issue (#1, filed by the vant lane) asked
the reference `DoorClient` to become wall-injectable and to read a 409/408
refusal body verbatim. Close it, bump the SPEC revision, and cut 1.2.0.

Shipped:

- **`lib/adapters/vant.mjs`**: `DoorClient` takes an injected `fetch`
  (`target.fetch`), defaulting to the global `fetch`; every remote call in
  `_fetch` rides `this._fetchImpl`. A host (vant, a browser app, a Worker) can
  now interpose its own wall (SSRF/DNS-rebinding refusal, circuit breaker)
  without forking the reference. Zero deps preserved.
- **The refusal-as-data rule** (already the behavior via the `parsed.ok ===
  undefined` guard) is now pinned by tests: a 409 (refused `act`) and a 408
  (honest `wait_for` timeout) return the door's own `reason` verbatim.
- **`SPEC.md` v1.2** (revision history updated): N25 (transport wall) + N26
  (refusal as data = N21 carried across the wire), both binding the reference
  CLIENT, not a door; conformance section notes they are OPTIONAL for a door.
- **Three new battery legs** (`tests/bridgeworks.test.mjs`, 64 -> 67): the
  injected fetch is the one called (global untouched); a 409 body verbatim; a
  408 body verbatim.
- **Docs**: `docs/adapters.md` (the injectable transport), `AGENTS.md` (SPEC
  revision line), a CHANGELOG entry, and the release post
  `docs/discussions/announcing-v1.2.0.md` + its index row.

Verified this round:

- `npm test` -> version-truth PASS, bridgeworks 67/0, release ladder 29/0.
- `npm run check` -> 20 checks, all pass.
- 1.1.1 was cut earlier this session (the status-page check-count fix + the
  eyestruct arm) and shipped through the OIDC ladder (publish -> release ->
  verify all green; npm latest 1.1.1, provenance present); both served ladders
  re-verified VERIFIED.

Still open (unchanged): the `wait_for` wire key -- the door tolerates both
`timeoutMs` and `timeout_ms`; the SPEC lists `timeoutMs`. Not worth a rename
while the door accepts both.

## 2026-11-10 - the 1.1.1 cut (the release ladder, continued)

Session context: 1.1.0 shipped end-to-end through the OIDC ladder, but one
commit sat unpushed on `staging` (the status-page check-count fix, still filed
under `[Unreleased]`). Continue the ladder: cut the patch.

Shipped:

- **The 1.1.1 cut**: `CHANGELOG.md` `[Unreleased]` -> a dated `[1.1.1]`
  (2026-11-10) with a fresh empty `[Unreleased]` above it; `package.json` +
  `package-lock.json` bumped to 1.1.1 (`npm version patch`); the README H1
  moved to `# gamestruct 1.1.1`. version-truth PASS.
- **`docs/discussions/announcing-v1.1.1.md`**: the release post (one file per
  release, the file IS the post; drafted against a shipped version only).
- **`docs/discussions/index.md`**: the v1.1.0 row corrected from "staged for
  the v1.1.0 tag" to "2026-11-09 on npm" (it shipped), and the v1.1.1 row
  added.

Verified this round:

- `npm test` -> version-truth PASS, bridgeworks 64/0, release ladder 29/0.
- `npm run check` -> 20 checks, all pass.
- `npm run doctor` -> both lanes print, a11y audit clean.
- The SERVED 1.1.0 re-verified through the post-publish ladder:
  `verify-release --npm --version 1.1.0` VERIFIED (provenance present, served
  tarball sha512 == registry integrity, 0 forbidden, 21 files), and
  `verify-release --gh --tag v1.1.0 --asset gamestruct-1.1.0.tgz` VERIFIED
  (release object exists, GH source tarball == git archive, asset sha512 ==
  registry integrity).

Still open (unchanged): the `wait_for` wire key -- the door tolerates both
`timeoutMs` and `timeout_ms`, so the two agree in practice; the SPEC lists
`timeoutMs` and the door's own comment says `timeout_ms`. Not worth a rename
while the door accepts both.

## 2026-11-09 - the release-post convention, and the 1.1.0 cut

Session context: the family convention (`docs/discussions/`, one
`announcing-vX.Y.Z.md` per release, the file IS the post) had not been ported
to gamestruct. Port it, then cut 1.1.0 through the family ladder.

Shipped:

- **`docs/discussions/`** - the release-post convention, following crashtest's
  index (the family source of truth). `index.md` carries the conventions
  (one file per release, the file IS the post, draft against a RELEASED
  version only, posting mechanics stay in the index) and an index table; a
  post per shipped release: `announcing-v1.0.0.md` (against the npm tarball)
  and `announcing-v1.1.0.md` (staged for the tag).
- **CHANGELOG date fixed**: the 1.1.0 section read `2026-11-04`; every 1.1.0
  commit is `2026-11-09`, so the section date was drift. Corrected to match
  the shipped day (the release-notes extraction feeds the GH release body, so
  a wrong date is published, not cosmetic).
- **The 1.1.0 cut**: staging fast-forwarded to main, tag `v1.1.0` pushed, the
  publish ladder (publish -> release -> verify) run end-to-end.

## 2026-11-04 - the remote catalog reads a world door's own snapshot

Session context: the cross-repo drift this repo carried forward from the 1.0.0
round -- "the SPEC's HTTP wire and the `DoorClient` disagree with the REAL
synmergia door" -- resolved, at least for the catalog leg.

The drift: `DoorClient.catalog()` over the wire read `observe().nodes`, but a
game door serves its OWN snapshot (a live world: `player`, `actions[]`,
`events[]`), never a serialized tree. Against the real door the catalog
returned `{ ok:false, reason:'observe returned no nodes' }` -- so a brain could
never auto-wire tools from a live Synmergia door. Proven live (a `DoorClient`
pointed at `127.0.0.1:3799`).

Shipped:

- **`doorNodes(snapshot)`** (`lib/adapters/synmergia.mjs`, exported): the ONE
  normalizer that folds the door's flat `actions[]` (each carrying a `kind` and
  a STABLE `ui:`/`world:` id) into the SPEC node shape. It reuses the SAME
  role mapping (`roleForKind`) and verb affordance (`actionsForRole`) the local
  `buildBridge` uses, so the remote catalog and the live tree can never drift.
- **`DoorClient({ mapNodes })`** (`lib/adapters/vant.mjs`): an optional
  normalizer; when present, `catalog()` folds the wire snapshot through it.
  Omit it and a door that serves no `nodes` refuses honestly, as before.
- Two new test legs (bridgeworks 62 -> 64): `doorNodes` shape + the remote
  catalog over a REAL world-door wire (a server serving `actions[]`, not
  `nodes`), including the honest no-`mapNodes` refusal. `npm test` 64/0 + 29/0,
  `npm run check` 20/0.
- **`labs/playtest.mjs`** -- the live play-test harness: a reference BRAIN that
  drives a RUNNING door through all five primitives. This is where `see` earns
  its keep -- the harness captures a frame at every step and reports the path,
  so a person can look at what the agent saw. It reads the door's OWN handles
  live (never a hardcoded id) and treats a refusal as a skipped step.

Verified live against the running Synmergia door: the remote catalog reads the
door's own handles (`ui:Login/.../UsernameField` with `set_value`,
`ui:.../LoginButton`, ...) and advertises the `see` tool; the harness drove
CharacterSelect -> GlobeWorld (`in_world: true`, 45 handles, 67 events) with
five captured frames.

Still open (unchanged): the `wait_for` wire key -- the door tolerates both
`timeoutMs` and `timeout_ms`, so the two agree in practice; the SPEC lists
`timeoutMs` and the door's own comment says `timeout_ms`. Not worth a rename
while the door accepts both.

## 2026-11-09 - 1.0.0: the terminal host, the DOM adapter, and the ecosystem split

Session context: the prior session landed the webform generality receipt
(f55d71d). This round makes the "one semantic tree, two lanes" claim real
across more surfaces and closes the debloat loop with the world.

Shipped:

- **The DOM adapter** (`lib/adapters/dom.mjs`): `fromElement(el)` walks a live
  DOM subtree into the tree, reading the ARIA attributes an accessible page
  already carries (`role`, `aria-*`, `alt`, `title`, `label[for]`) and falling
  back to tag/text. Duck-types the element interface, so it runs on a real DOM
  in a browser and a plain fixture in Node (zero deps, no jsdom). The sharpest
  generality receipt: an accessible page is ALREADY a door.
- **The TUI host** (`lib/hosts/tui.mjs`): the human lane with no pointer.
  `render` draws a text frame; `key` drives it (tab walks the focus order,
  `enter` runs the node's DEFAULT action, typing sets a value) using the SAME
  handles the agent lane uses. New `gamestruct tui` command; on a pipe it
  prints one frame and exits.
- **The Synmergia adapter is now pinned to the REAL door** (`lib/adapters/
  synmergia.mjs`): it maps the door's actual `observe()` snapshot and reuses the
  door's own handles (`ui:<path>` / `world:<id>`) UNCHANGED, so `act(handle)`
  forwards the exact string the door's `activate_by_id` matches. Five legs.
- **Ten new test legs** (`tests/bridgeworks.test.mjs` now 47): DOM (both lanes,
  label[for], aria-hidden pruned, role/name order, act routing) + TUI (frame,
  focus order, default action incl. a slider, hint).
- **Framing + version**: README/SPEC/docs/AGENTS say "the lane bridge"; the
  ecosystem split is explicit (gamestruct owns the generic lane; a world owns
  its door; a brain owns its client). Bumped to **1.0.0** (version-truth PASS).

The debloat (the world side, synmergia staging `7ac65e47`):

- The Synmergia AgentDoor dropped its hand-rolled generic protocol - MCP
  JSON-RPC (`/call`), a tool catalog with inputSchema, a vant-shaped
  `/mcp/exec` - because gamestruct now owns it. The door (332 -> 288 lines)
  serves only the four primitives plus its own `/coord` multi-agent extension.
  `/act` accepts the gamestruct `{id, verb, value}` body. The web client's dead
  `/tools` call is gone; its `/coord` call (which the door never served) now
  works. Receipts: driver 25/0, coordinator 30/0. Vant's client followed
  (`/mcp/exec` -> `/coord`, `timeoutMs`), test 17/0.

Gates: `npm run check` 17/0, bridgeworks 47/0, release ladder 29/0,
version-truth PASS, offline pack ladder VERIFIED (21 files, bin --version
1.0.0), web build 8/8 pages + SEO clean.

## 2026-11-09 - the first build: the library, the landing, the docs, the battery

Session context: prior session lost. The spec commit (`dfc1195`) was on `main`
and `staging`; the whole build (library, tests, docs, landing, CI) was in the
working tree, uncommitted. This round finishes and lands it.

Shipped:

- **The library** (`lib/`, zero deps, plain ESM): `roles` (ARIA-aligned
  vocabulary), `tree` (the semantic tree + stable handles), `events` (the
  bounded ring with an honest cursor), `bridge` (the door: four primitives),
  `profiles/human` (render/a11yDump/audit), `profiles/agent` (toolCatalog/
  affordances/toolCall), `bindings/http`, `bindings/mcp`, and two reference
  adapters (`adapters/synmergia` = the world; `adapters/vant` = the brain).
- **The CLI** (`bin/gamestruct.mjs`): `check` (self-checks) and `doctor` (both
  lanes + the a11y audit on a demo surface).
- **The battery** (`tests/bridgeworks.test.mjs`): 31 assertions over the tree,
  both lanes, both bindings, and both adapters.
- **The landing** (`web/`): a prestruct/Vite/React site adapted to the
  gamestruct identity, driven by `site.config.js`; SEO audit 0 failures / 0
  warnings, prerender 3/3, sitemap 3 `<loc>`, `llms.txt` emitted.
- **The docs** (`docs/`): a Jekyll rig (freestruct config generated from
  `site.config.js`), 7 pages, nav in `docs/_data/nav.yml`.
- **The site sync** (`scripts/sync-site.mjs`): emits `docs/_config.yml`,
  `docs/freestruct.config.yml`, `web/public/robots.txt`, and
  `web/public/site.webmanifest` from `site.config.js`; `--check` gates drift.
- **CI** (`.github/workflows/`): `test.yml` (the battery + web build + Jekyll
  docs build on PR), `docs-deploy.yml` (thin caller of the freestruct docs
  lane), `staging-ff-sync.yml` (FF staging to main after a promotion).

Verified this round:

- `npm test` -> 31 pass / 0 fail.
- `npm run check` -> 17 self-checks, all pass; `node --check` clean on every
  module.
- `npm run doctor` -> both lanes print, a11y audit clean.
- `npm run build --prefix web` -> clean; SEO audit 0/0.
- `bundle exec jekyll build` (docs, Ruby 3.4 deps resolved locally) -> 7 pages
  built, nav baseurl-relative.

Finding carried forward (cross-repo, NOT fixed here): the SPEC's HTTP wire
(`/act` `{id,verb?,value?}`, `/wait_for` `{predicate,timeoutMs}`) and the
`DoorClient` in `lib/adapters/vant.mjs` disagree with the REAL synmergia door
(`/act` `{id,args}`, `/wait_for` `{predicate,timeout_ms}`) and the vant
client (`lib/adapters/synmergia.js`). The gamestruct library is internally
consistent; the drift is between the library and the two live consumers.
Decide the canonical shape (or make the binding tolerant of both) before a
real cross-repo call is trusted.


## 2026-11-10 - the adopter sweep reaches gamestruct: #35

Propagates the coreforge adopter-sweep fixes (dhaupin/coreforge#52).

- **#35** - `test.yml` gains the arm-gated eyestruct row (pinned `eyestruct@1.1.0`, gated on `labs/.eyes/manifest.yml` existing) running the browserless, read-only `eyestruct gate`. Canon stays CI-cut; the battery only refuses drift. An unseeded repo stays parked instead of fake-red.
- **#48 / #49 - already correct here.** The `.gitignore` docs block already carried `docs/.jekyll-cache/`, `docs/.jekyll-metadata`, `docs/pagefind/`, `docs/pagefind*`, and `docs-deploy.yml` already triggers on `site.config.js` + `scripts/sync-site.mjs`. No change needed.
- **Receipt:** edited YAML parses. No version bump; v1.0.0 still held.

---

### 2026-11-03 - session: breadcrumbs on (engine + this site)

Google Search Console showed the family's properties under a breadcrumbs enhancement with 0 results. Recon split the fleet: the docs sites run freestruct (auto BreadcrumbList since 1.1.0); the product sites run prestruct, whose `buildJsonLd()` is site-wide by contract and could never emit a per-route trail. prestruct gained engine-level `breadcrumb: true` (injectMeta already owns the route path); this repo turned the discovery surface on.

- `scripts/sync-site.mjs` renders `breadcrumb: true` into `docs/freestruct.config.yml` (regenerated, sync:check PASS); `web/ssr.config.js` - `breadcrumb: true`.
- Receipts: docs config validates against the pinned engine; docs sync:check PASS where generated; prestruct's own `example/` build proves emission (BreadcrumbList on a sub-route, none on `/`).
- No version bump; a discovery-surface opt-in.

---

## 2026-11-11 - the mobile nav fits the viewport

Owner report (mobile-first): the header overflowed the phone screen and the burger - the only menu control below 640px - sat off-screen. Measured at 390px (headless probe): `document.scrollWidth` 431 vs `clientWidth` 375; the burger at x=397..431. The right cluster (GitHub icon + paint-scheme select + theme switch + burger) needs ~200px against ~144px free after the wordmark.

- **Fix (`web/src/styles.css`, the 640px block).** The decorative badge hides, the gaps tighten (`.nav-inner` 22->8px, `.nav-right` 8->4px), and the wordmark may shrink (`.brand { min-width: 0; overflow: hidden; white-space: nowrap }`). Every control is kept; the row can always fit, so the burger is always reachable.
- **Receipts.** Rebuilt dist probed at 320/360/375/390/414px - no overflow at any width, burger on-screen, all controls present. `npm run check` green.
- **Fleet.** The same defect + fix landed in all 9 sites carrying the family shell (coreforge, crashtest, govstruct, monoforge, poststruct, eyestruct, packstruct, memstruct, gamestruct); coreforge's `templates/site/` carries the same block, so a stamped repo inherits it.

---

## 2026-11-12 - the family status grid lights up (the CSP connect-src fix)

Owner report: the `/status` page's family grid showed a bunch of rows reading "not serving the dialect (Failed to fetch)".

**Root cause (measured, not guessed).** The server half was already correct: every sibling's `/status.json` answered `200` with `access-control-allow-origin: *`. The failure was the page's own `Content-Security-Policy`, whose `connect-src` was `'self' https://cloudflareinsights.com` (the generic template value). `connect-src` governs `fetch()` BEFORE any CORS header is consulted, so the browser refused every cross-origin read and the island rendered the refusal as "Failed to fetch" - a dark row with a correct 200 behind it. Receipt: headless chromium on `/status` logged `Refused to connect because it violates the document's Content Security Policy` for each sibling origin; the same probe against the served files showed 200 + ACAO `*`.

**Fix (`web/public/_headers`).** `connect-src` now lists the family member origins the island fetches (`web/src/components/FamilyStatusIsland.jsx`), self excluded. The list must stay a superset of the island's table minus self.

**The guard (a new law ships with a fixture that breaks it).** `tests/status.test.mjs` gains the reader-clause leg: it reads the island's `origin:` rows and the served CSP, and fails by name for any sibling origin the CSP omits. Proved both ways - removing an origin from the CSP fails the leg; restoring it passes.

**Scope.** The same defect + fix landed in gamestruct (the sibling whose island also fetches the full family). The other island repos already carried the sibling origins in their `connect-src`.

### 2026-11-12 - session: the island sees the whole family (interop)

The family release-readiness pass (owner-driven) swept all eight island sites. One interop defect: the `/status` island hand-types its sibling set, and this site's set had drifted - this site listed seven members (through `gamestruct`), missing `memstruct`. Both members already serve the family-status@1 dialect, so this page simply could not render them.

- **The fix.** `web/src/components/FamilyStatusIsland.jsx` now lists every other family member, and `web/public/_headers` `connect-src` gains `https://gamestruct.creadev.org` and `https://memstruct.creadev.org` (the reader half - CSP governs `fetch()` before any CORS header). The reader-clause guard stays green.
- **The sibling census (receipts).** Eight sites carry the island: eyestruct, crashtest, poststruct, packstruct, govstruct, monoforge, gamestruct, memstruct. Only `memstruct` listed all eight; the rest were missing the two newest members. All eight are now aligned (self handled per each site's own convention - crashtest/govstruct/monoforge exclude self, the rest include it).
- **Battery.** `npm test` green after the change.
- **The parent receipt.** The full pass (CSP sweep = no live bug remains; `npm audit --omit=dev` = 0 vulnerabilities across all eleven packages; `npm pack --dry-run` clean; two railyard ledger drifts fixed) lives in `dhaupin/railyard` (`CHANGELOG.md` + `labs/TASKS.md`).
- **No version bump.**


### 2026-11-12 - session: the Dependabot flow lands (railyard#31)

- **Change.** Added `.github/dependabot.yml` (weekly Monday, grouped minor/patch, majors alone, plus the `github-actions` ecosystem). npm directories `/web`.
- **Shape (receipt).** `dhaupin/creadev` PR #38 (`fca49c6`); the family-wide rollout is tracked on `dhaupin/railyard#31`.
- **Guard.** railyard's `scripts/check-dependabot.cjs` (the shape) + `scripts/check-dependabot.test.cjs` (it bites), wired into railyard CI.
- **No version bump.**

### 2026-11-12 - session: the v1.3.0 cut

The family release-readiness pass (owner-driven). This repo's cut:

- **Version.** `1.2.1 -> 1.3.0` (package.json + the README H1 status copy, leg-pinned by `tests/version-truth.mjs`). A minor: `DoorClient` gains a `principal` for multi-agent doors.
- **Changelog.** `## [Unreleased]` cut to `## [1.3.0] - 2026-11-12`; entries stay verbatim.
- **Announcement.** `docs/discussions/announcing-v1.3.0.md` + the index row.
- **Release.** Branch -> PR -> `staging` -> PR -> `main`, then the `v1.3.0` tag drives the OIDC ladder.

---

### 2026-11-13 - session: the /web family matrix (React 19 + Vite 8, prestruct ^1.5.0)

Unblocked by prestruct 1.5.0 (it widened its peer ceilings `react`/`react-dom` `>=18 <20`, `vite` `>=5 <9` after the example-lane bake proved React 19 + vite 8). This repo's own landing site moves onto the matrix.

- **web/package.json.** `react`/`react-dom` `-> ^19.3.1`, `vite` `-> ^8.3.7`, `@vitejs/plugin-react` `-> ^6.3.0`, `prestruct` `-> ^1.5.0`; `engines.node >=20.19` (vite 8's floor).
- **web/vite.config.js.** `manualChunks` is a FUNCTION (the object form vite <=7 accepted is rejected by rolldown); `minify: 'esbuild'` dropped (esbuild unbundled, oxc default).
- **Proof.** The site bakes 8/8 pages, audit 0 failures, on the new matrix; the repo's own battery + `check` stay green.
- **No version bump** (the repo's own landing site, not the shipped surface; the crashtest `deps: web toolchain` precedent).


---

### 2026-11-13 (cont.) - the release posts were invisible to the sitemap (permalink shape)

Every `docs/discussions/announcing-vX.Y.Z.md` carried a dotted, slashless permalink; Jekyll emits the page extensionless (Ruby reads the `.0` as a file extension) and freestruct's `.html`/`.htm` scanner never sees it - no sitemap `<loc>`, no og/canonical, though the pages serve 200. The live sitemap listed none of them. Fix: trailing-slash every permalink; rebuild the index (rows link the slash form, newest first, stale "staged for the tag" markers corrected against the registry). Two biting tests in the post-permalinks test. Ported from eyestruct.

---

### 2026-11-15 - session: the v1.4.0 cut (the packs surface)

The family release-readiness pass (owner-driven). This repo's cut:

- **Version.** `1.3.0 -> 1.4.0` (package.json + the README H1 status copy, leg-pinned by `tests/version-truth.mjs`). A minor: the packs surface lands (`lib/packs.mjs` + `packs/public/bridge-shapes/`), packstruct@1 parity with the family.
- **Changelog.** `## [Unreleased]` cut to `## [1.4.0] - 2026-11-15`; entries stay verbatim.
- **Announcement.** `docs/discussions/announcing-v1.4.0.md` + the index row.
- **Release.** Branch -> PR -> `staging` -> PR -> `main`, then the `v1.4.0` tag drives the OIDC ladder.

## 2026-11-17 - the third binding: EMBEDDED (SPEC v1.3, N27) - PR #34 -> staging

**Context.** Synmergia's wasm build could not expose `window.SynmergiaAgent` at
all: the hooks installed, but every call came back `undefined`/`null`. Root-
caused to three marshalling laws that hold at once across a language boundary,
each live-verified by isolating a retained callback:

1. a host callback **runs**, but its **return value never crosses back** --
   every type (int/String/Dictionary) arrived as `null`;
2. a structured **argument** arrives as an **opaque foreign handle** -- a JS
   object reached GDScript as a `JavaScriptObject`, never a `Dictionary`;
3. an object literal **containing** host callbacks does not survive the
   outbound marshal -- `window.SynmergiaAgent = {...}` landed as `undefined`.

**Diagnosis that shaped the work.** These are not Synmergia quirks; they are
what a language boundary does. gamestruct defined two bindings, both wire-based
(HTTP, MCP), and both assume a serializer at each end. A boundary crossing has
none, and it fails SILENTLY. So the missing thing was a third binding, not a
patch to the game.

**Shipped (PR #34).**
- `lib/bindings/embedded.mjs` (exported `gamestruct/embedded`): `createDoor`
  (host half: JSON strings out) + `createFacade({callbacks, read})` (client
  half: parsed objects in, injected side channel). Every failure is an honest
  `{ok:false, reason}`; the side channel is injected, never assumed.
- SPEC **v1.3**, rule **N27 (the boundary carries text)** + section 7.3.
- `DoorClient` gains an `embedded` transport, so a brain never learns which
  transport it is on.
- 9 tests including a **boundary simulator** that enforces all three laws;
  revert-checked (trusting the return value -> 77 pass / 1 fail).
- Docs + 2 self-checks.

**Gates:** `npm test` 116/0; `npm run check` 22/22 + packs 5/5 + lint +
conformance 10/10; CI `battery` + `Cloudflare Pages` green at `906cc7c`.

**Lesson (the battery).** `gamestruct check` and CI's `battery` leg are NOT the
same gate: `web/scripts/build-status.mjs` reconciles the live self-check run
against the committed `labs/battery.json`, and a live check not listed there
reads `UNLISTED -> RED`. I added checks without editing the contract, so CI
went red while everything passed locally. The contract's own note says it:
"Edit this file in the same commit that adds or removes a check." Verify with
`node web/scripts/build-status.mjs` (the emitter itself), not `gamestruct check`.

**Next (outside-in).** Wire Synmergia's `web/shared/agent-client.js` and
`web_input_bridge.gd` onto `gamestruct/embedded` so the in-page lane stops
hand-rolling the side channel and inherits N27 by construction; then re-pin.

## 2026-11-20 - release: v1.5.0 (the embedded binding ships)

**Merged first.** PR #34 (feat/embedded-binding) merged into `staging` at
`66dbeb7`. Full gate green on the merged tip before the release branch was cut:
`npm test` 116/0, `npm run check` 22/22 + packs + lint + conformance 10/10,
status emitter "selfcheck 22 PASS".

**What the release commit carries** (the ladder, matching `release/v1.4.0`):
- `CHANGELOG.md` - `## [1.5.0] - 2026-11-20` inserted under `[Unreleased]`, the
  existing `### 2026-11-17 - the third binding` sub-heading riding along.
- `package.json` + `README.md` H1 -> 1.5.0 (version-truth pins both).
- `docs/discussions/announcing-v1.5.0.md` + the index row.
- This log entry.

**Version call: minor, 1.5.0.** Additive only - a new module, a new export, a
new optional client target, and a SPEC rule explicitly marked OPTIONAL. No
existing HTTP/MCP door changes behavior. 1.5.0 was unclaimed on npm (latest was
1.4.0), so no collision.

**Packs audit (asked, verified).** `packs/public/bridge-shapes` ships COMPLETE
in the tarball - `tar -tzf` matches `find packs -type f` byte for byte, all 6
files including the clean + broken conformance fixtures and `test/fixtures/run.mjs`
(the manifest's `armedCoverage`). Verified against an INSTALLED tarball, not just
a dry-run listing: `packstruct lint --deep` passes and the fixtures run green
("all 5 check(s) armed on clean + broken + absent - PASS"). The `files` field
ships `packs/` wholesale, so no fixture is silently dropped by `.npmignore`.

**Pre-existing, not ours.** The web build prints `WARN what/index.html:
description 166 chars (outside 70-165)`. Confirmed by building at tag `v1.4.0` -
it warns there too. A warning, not a failure; left alone.

**Known gap (follow-up, not blocking).** `tests/version-truth.mjs` claims to pin
"every surface that names the CURRENT version" but pins only 3 (web/package.json,
README H1, the site.config badge derivation). The discussions post frontmatter
`version:` and the index table version are hand-edited and unguarded - the exact
"silently-shrunk battery" class `labs/battery.json` exists to refuse, but for
version strings.

## 2026-11-20 - v1.5.0 tagged and published (and the ladder lesson)

**Tagged and shipped.** `v1.5.0` (annotated, `gamestruct 1.5.0`, matching the
v1.3.0/v1.4.0 message form) on `02b6225`. `publish` job green: npm `latest` is
`1.5.0`. GH release published with the registry tarball attached
(`gamestruct-1.5.0.tgz`, 53,819 bytes). The registry tarball, the release asset
and a local `npm pack` are byte-identical (`sha256 7d4677e3...`). `staging`
fast-forwarded to `main` by the sync job.

**The ladder failed, not the release.** `publish` succeeded, then `release` and
`verify` failed. The attach step polls `npm pack gamestruct@V` for 60x5s (5 min);
the registry read replica took ~6 min, so the step gave up. Because the release
object is cut BEFORE the tarball attach, the failure left a PUBLISHED release
with ZERO assets, and verify then correctly refused.

Recovered by hand: attached the registry tarball to the release, re-ran the
failed jobs -> all three green. Verified independently rather than trusting the
workflow's own report.

**Fixed properly (PR #37, merged).** Bound 60 -> 90 attempts with a 5s -> 30s
backoff (43 min worst case, far inside the job limit). Validated with `bash -n`
and by driving the loop with a fake `npm` that fails twice (recovers on attempt
3, backoff visible). Lesson for the next cut: a *published* release can carry
zero assets, so "npm has it" is not the whole check - assert the asset too.

**Process note (this round's real drift).** `docs-deploy.yml` deploys on push to
`main`, NOT on the tag, so merging the promote PR published the announcement
post while npm still served the previous version - the exact "fiction by
promotion" the discussions index forbids. The window closed when the tag was
pushed. If a future cut wants zero window, gate the docs deploy on the tag or
land the post in a follow-up commit after publish. Not changed here: the current
order (promote, then tag within minutes) is the established flow.

**Still open (follow-up).** `tests/version-truth.mjs` pins only 3 surfaces while
claiming "every surface that names the CURRENT version". The post frontmatter
`version:` and the discussions index row are hand-edited and unguarded.

## 2026-12-02 - the a11y vocabulary and the honest wire (SPEC v1.4, N28/N29)

**Why.** The DOM adapter named `ROLES.NAVIGATION/MAIN/FORM/TABLE/OPTION`, none
of which existed, so those elements (and every `<option>`) silently vanished -
a real `<select>` reached both lanes with no choices. Separately, two remote
paths said less than they knew: a function predicate crossed the wire as
nothing and the door matched everything, and the catalog hardcoded
`canSee: true` so a blind door advertised an eye it did not have. And the
Synmergia remote normalizer saw only `actions[]`, so a brain over the wire
could not see health/target/party while the local lane could.

**What landed.**
- `lib/roles.mjs` - add `navigation main form table tablerow tablecell listbox
  option`; `option` is interactive (default `select`).
- `lib/tree.mjs` + `lib/profiles/human.mjs` - a node carries `selected`; the AT
  record and `a11yDump` render it.
- `lib/adapters/dom.mjs` - options become selectable nodes with value/selected;
  `<tr>/<td>/<th>` keep table structure; `<select multiple>` is a listbox;
  container roles take an explicit name only (never their text); `_wire` wires
  exactly the declared verbs.
- `lib/bridge.mjs` + `lib/bindings/http.mjs` - `observe()` and `/health`
  report `canSee` (N29); `/wait_for` refuses an absent/non-object predicate
  with 400 (N28).
- `lib/adapters/vant.mjs` - a remote function predicate is refused client-side;
  `catalog()` reads the door's `canSee` (or an explicit `canSee` option);
  `pursueOne` folds a world door through `mapNodes` instead of reading
  `snap.nodes` directly.
- `lib/adapters/synmergia.mjs` - `buildBridge` and `doorNodes` share one
  `_populate`, so remote and local describe the same world; both wire only the
  declared verbs.
- SPEC **v1.4** - N28, N29, the node `selected` field, the role list.
- `packs/public/bridge-shapes/index.mjs` - mirror `option` in the pinned
  INTERACTIVE_ROLES.

**Gates.** `npm test` 99 + 37 / 0 fail. `npm run check` 26 selfchecks + packs
5/5 + lint + conformance 10/10. `node web/scripts/build-status.mjs` -> selfcheck
26 PASS. `labs/battery.json` updated in the same commit (4 new checks).

**Not done on purpose.** No version bump and no discussion post: this is the
feature work on `staging`, and a post must describe a RELEASED version. The
release cut (package.json + README H1 + CHANGELOG section + post + index row)
is a separate step.

**Closed in this session.** The pack's INTERACTIVE_ROLES was a hand-mirror of
lib's with nothing asserting the two sets were equal. The set is now exported
and `tests/packs.test.mjs` compares it with `lib/roles.mjs` - the same drift
class that dropped `option` from the tree.

## 2026-12-02b — issues #53, #54, #48

Picked up the open issue queue. #53 (audit name laws) and #54 (the audit
runner) landed together because the runner is the audit's CI surface; #48 was
already fixed in-tree.

**#53 — three checks, on by default.** `human.audit` now flags `glyph-name`
(1-2 chars unless a two-letter word, or punctuation-only), `placeholder-name`
(`@Button@463/464`, `Button2`, `Label5`) and `duplicate-name` (two interactive
nodes, one name; each failure names the partner). A deliberate pair is allowed
only by exact handles (`allowDuplicates`). `auditNodes(nodes)` exposes the same
law for a plain snapshot. SPEC N30, including the note that a stale name is not
statically detectable. The `bridge-shapes` pack gains the two name checks and
an adversarial `hud/` fixture (11 glyph toggles, a "Say" pair, a placeholder)
whose only defect is its names; a parity test compares the pack's predicate
copies with `lib/profiles/human.mjs`.

**#54 — the runner.** `lib/audit-runner.mjs` (`runAudit`) and `gamestruct
audit` drive HTTP (`--door`), embedded (`--embedded`), and in-process surfaces
with the same `auditNodes`; `--json`, `--wait-for`, `--map-nodes`,
`--allow-duplicate`, and exit 0/1/2. SPEC N31. `tests/audit-runner.test.mjs`
spawns the published CLI for the exit-code contract, including an embedded
facade built from `createDoor` + `createFacade` (no browser) and a world door
folded with `--map-nodes`.

**#48 — already fixed.** `.github/dependabot.yml` carries `update-types:
[minor, patch]` on the `github-actions` group; closed with a pointer.

**Not done.** #52 (adopt eyestruct as the one capture adapter) needs the
`eyestruct` package and a capture lane; out of scope for this session and left
open with its acceptance list intact.

Gate: `npm test` 117 + 37 pass; `npm run check` 28 selfchecks, packs 7 rows,
lint + conformance 10/10; status.json written. Guards mutation-checked.

## 2026-12-02c — issue #52 (the eyes adapter)

`lib/adapters/eyestruct.mjs` ships `createSeeAdapter({ spot, captureSession })`
and `eyestructSpot()`: URL mode shells `eyestruct spot --json` and normalizes
the receipt; session mode takes a live page's pixels, applies eyestruct's
artifact naming (`labs/.eyes-candidates/spot-<host>__<slug>_<ts>.png`) and the
same 1 KiB floor, then emits the N22-N24 descriptor. Zero dependencies - both
collaborators are injected, so `eyestruct` is never imported.

eyestruct 1.3.2's `spot` is URL-only, so the live-session lane supplies its own
frame; if eyestruct grows a session verb, `captureSession` drops and the
adapter delegates. That is written down in the SPEC reference paragraph, not
hidden.

`docs/ci.md` is new (nav row): the audit gate with no browser, the eyes with
one, the offline bundle lane, and the no-root playwright-core + apt
`--print-uris` + `dpkg -x` + `LD_LIBRARY_PATH` recipe. `docs/adapters.md` gains
the adapter section. `tests/fixtures/eyes-frame.png` is a real 64x64 PNG; a
3-byte frame fails loudly. Tests 126, selfcheck 29.

Follow-up (Synmergia, tracked there): switch the door onto the adapter and
delete its GDScript capture mirror.

## 2026-12-02d — staging is a superset of main, and eyestruct gets the session ask

`origin/main` merged into staging (309dd26): the v1.5.1 release merges and the
npm group bump (#49) now ride the integration line, so the next promotion is a
fast-forward. The only conflicts were `web/package.json` + its lock: resolved
to the newest of each (prestruct 1.6.0, vite 8.4.0, react-router-dom 7.18.7)
and the lock regenerated. 126 + 37 tests, 29 selfchecks.

eyestruct side: issue dhaupin/eyestruct#121 (`spot --session`) and PR #122.
The adapter's `captureSession` stays as the documented workaround until the PR
ships; then it drops and both modes delegate to `spot`.

## 2026-12-02e — the world stops carrying the contract (SPEC v1.5, N32/N33)

Reviewed synmergia@f2470df (pin v1.5.1) end to end — `labs/synmergia-review.md`
holds the findings with file:line evidence. The short version: the world built
334 lines of hand-rolled HTTP, flattened its a11y tree into an action list the
adapter had to re-invent a tree from, and owns a per-host MCP sidecar nobody had
written. The first and third are the contract's job.

Absorbed this round:

- `lib/surface.mjs` + `lib/presets/godot.mjs` (N32): `rowsToTree` /
  `buildSurface` fold a flat row list into the ONE tree. The handle survives
  unchanged, the hierarchy comes from the path prefix of the handle, a kind maps
  through a preset, `live: true` promotes to `status`. The synmergia adapter now
  shares the preset table (one mapping per toolkit).
- `lib/mcp-stdio.mjs` + `gamestruct mcp --door` (N33): a running door as an MCP
  server on stdio. Every call delegates to the same handler over a fresh
  snapshot; `events` is forwarded; a dead door is a named error.
- `Bridge.act` settles a promise (and a rejection is a refusal); `toolCall` and
  the HTTP `/act` await it. N8 refined: an explicit `actions: []` is a lawful
  read-only node.

Tests 146 + 37, selfcheck 31, packs 10/10. Issues filed on gamestruct for the
remaining absorbs (bundle-embedded, the predicate vocabulary, approval as a
refusal, a lawful data: URL for `see`); gamestruct#55 tracks the eyestruct
session hand-off.

## 2026-12-02f — the last four (SPEC v1.6, N34/N35/N23/N27)

- N34 `lib/predicates.mjs`: the shared `wait_for` vocabulary + `observe()`
  advertises it. The `event` key reads the ring from the wait's cursor.
- N35 `lib/approval.mjs` + bridge: a gated act refuses with a token, parks
  itself, `pending()` lists it, `approve`/`reject` emit `approval` (parking is
  `approval_parked`, so a waiting client is not woken by the request).
- N23: a bounded `data:` URL is a lawful `see` descriptor (2 MiB), so an
  in-page canvas can have eyes; non-image/oversized is refused by name.
- N27 tool: `gamestruct bundle-embedded --out <path> [--check]`, a
  zero-dependency deterministic IIFE builder that refuses syntax it cannot
  carry.

Tests 146 + 15 + 37, selfcheck 35, packs 10/10. Next: the synmergia release
note issue.

## 2026-12-02g — QC round 1 (the adversarial pass)

Nine real defects in the v1.5/v1.6 work, all fixed with regressions in
`tests/qc-edges.test.mjs` (19 cases): the fold's order-dependence and cycle
orphaaning, invented names, prototype-key roles, `waitFor` throws/async false
success, MCP notifications, mapper/duplicate crashes, phantom tools without
`act`, approval copies/summary/ring mutation, script `see` urls, and a bundle
IO crash.

Round 2 (consistency + usability + the whole lane): the MCP bridge now carries
the door's own scalar fields through `observe` (a world predicate stays
meaningful), the syntax gate is a glob (`scripts/check-syntax.mjs`, 50 files)
instead of a hardcoded list, `--help` goes to stdout and an unknown verb names
itself, the data-URL rule citations were renumbered from N24 to N23, and a
cross-lane parity test drives a folded door over real HTTP (wire == focus order
== tool catalog).

Round 3 (the wire, the tools, the tree, the embedded boundary): injective tool
names (a collision acted on the wrong control) + the 64-char cap; `args: null`;
a malformed query escape; `MAX_BODY`/`MAX_WAIT_MS` ceilings; a circular result
(500 / -32603, never a hang); `focusable` agreeing with `actions`; an async act
over the embedded boundary (was `{}`); the facade's predicate vocabulary; an
iterative `Tree.walk`; and `import.meta`/dynamic-import refusal in the bundle.
Round 4 (the adapters): an invalid ARIA role adopted as-is, a hidden input as a
textbox, a non-numeric aria value as NaN, a wrapping `<label>` ignored, a
prototype key as a role (webform + the Godot preset), and the world adapter
inventing names / dropping id `0` / crashing on a circular event.
Round 5 (the client transport): DoorClient had no timeout (a hung door hung the
brain) and a 200-with-no-body returned null. Both are named refusals now.
Round 6 (the real thing): installed Chromium + the official MCP SDK outside the
repo and ran the lane for real. Found that DoorClient's default fetch was
unbound (every browser request died with "Illegal invocation"), that the DOM
adapter's placeholder outranked a native <label>, that a table's <caption> was
ignored, and that a heading carried no level. Verified our tree against
Chromium's own accessibility tree (role + name, no mismatches), the MCP SDK
against `gamestruct mcp` over stdio, and 460 parallel primitives against one
door. Harnesses: labs/qc-browser-dom.mjs, qc-browser-lane.mjs, qc-mcp-sdk.mjs,
qc-load.mjs (need playwright / the SDK; not in npm test).
Round 7 (the eyes + the ring under real size): a real Chromium screenshot
round-tripped through the data: eyes, which showed the ring retaining every
capture (256 x 2 MiB = ~512 MiB) and re-serializing it on every poll. A see
event is a summary now, and RING_DETAIL_MAX bounds any entry by size (N24b).
Tests 205 + 37, selfcheck 35, packs 10/10. Known limitation, documented in
N35: the approval DECISION surface is the host's (the contract carries the
refusal + event; the bridge invents no node for a decision it does not own).
Also: a world-specific *computed* predicate (`hp_below`) stays door-side; over
MCP a client polls `observe` and evaluates the core set itself.

### 2026-12-02 (cont.) - session: the lane goes live, and the pixels disagree with the tree

Synmergia shipped the in-page agent lane (`agent: true` in `web/config.js`, PR #199 -> staging -> promote #201 -> main). Verified on the deployed world, not a local pck.

- **The lane answers.** `labs/qc-live-synmergia.mjs` against `synmergia.creadev.org`: `enabled: true`, `in_world: false`, scene `MainMenu`, one action, and `act` -> `{ok: true}` (the old honest refusal is gone). All six checks pass. The harness gained `QC_CHROME` so a system chromium can stand in when playwright's bundled one is absent.
- **It plays.** Driving by label took the wire from `MainMenu` to the `Login` scene unaided; `set_value` works on a live text field (`{ok:true, verb:"set_value"}`, value read back, field focused).
- **The eyes caught what the tree could not.** `eyestruct spot --session` (its PR #122) captured the same instant from a second process. The tree said "Sign in to your account / Create a new account"; the screen showed a dangling "Display Name (optional)" label, an unlabeled email field, and buttons reading "Create & Enter" / "Back to Login". Three defects, one comparison: dhaupin/synmergia#202. A structural audit cannot see this - the pixels are the missing witness.
- **Wire findings, filed as follow-ups.** `observe` advertises no verbs per action (a client guesses `set_value` from `kind`), and an unknown verb folds into activation: `act(id, {verb:'nonsense'})` returns `{ok:true}` - the silent-success class N21 forbids. Not fixed here; it is a door design call.
- Gates: `npm test` + `npm run check` green; the eyestruct suite (257) green on its PR head.

### 2026-12-02 (cont.) - the wire declares its verbs, and refuses the rest

The two holes the live play-test found, closed at the source:

- **`observe` publishes `verbs`.** Every entry carries the exact set its handle
  accepts: `["set_value"]` for a text field or a range, `["activate"]` for a
  button, a toggle, a row or a world entity. A client no longer infers the verb
  from the class name.
- **`act` refuses a verb the handle cannot satisfy**, by name
  (`unknown verb 'nonsense' on 'ui:...' (verbs: set_value)`). A bare `act(id)`
  stays activation (the in-page client's shape). The silent-success class is
  gone: `act(id, {verb:'nonsense'})` used to answer `{ok:true}`.
- **The adapter reads the declaration** (N9): a door that publishes `verbs` is
  believed; a door that predates the field keeps the role-derived fallback.
- Receipts: `test_agent_wire_verbs` (14 assertions, 7 fail on the old wire) in
  DEFAULT_SET; `test_agent_driver` 41/41; gamestruct 213 + 37 with two new
  adapter tests.

### 2026-12-02 - session: Agent time adopted

- `AGENTS.md` carries the Agent time policy (railyard#125) near the top, before the layout. Prose policy, not a battery check.
- Gates: `npm test` and `npm run check` green.

### 2026-12-02 - session: the hardening round (nine defects)

A read of every surface (not the happy path), each suspect confirmed with a
probe against the shipped code before it was touched:

- **removal leaked.** `Bridge.remove` pruned before asking `_isDescendant`, so
  handlers and parked approvals below a removed node survived forever.
- **verbs diverged.** `treeFromNodes` forced `actions: []`; the row fold
  derived them. The same surface was inert through a door.
- **the documented `rows: fn` built nothing.** A thunk is not an array.
- **`?full=false` was true.** A query string is text.
- **MCP answered notifications** (and not `ping`); the stdio loop hid it.
- **`observe()` returned live nodes.** A consumer could corrupt the surface.
- **the ring's bound was per-value.** 4000 keys = 46 KB under a 4 KB ceiling;
  `__proto__` was applied as a prototype.
- **two unbounded buffers**: the stdio line and the client's response.
- **two host values hit a sink**: a DOM id became selector text, and a node
  name became a terminal escape.

Perf on the same box: reverse-order node list 30 s+ -> 10 ms; a11y dump of a
4000-deep tree 194 ms -> 12 ms; `observe` at 20k 8 ms -> 7 ms with copies.

Also found: `tests/rules-index.test.mjs` (house rule 4) was not in the
`npm test` script. Wired in; it immediately caught the new N38 as uncited.

Gates: `npm test` 234 + 37, `npm run check` green, `npm run doctor` clean.
SPEC v1.8 records the contract side (N38 + seven tightened rules).


### 2026-12-02 - session: the second pass (a row is not a control, a blind world still perceives)

The follow-up pass, driven by what the reference world actually does rather
than by the happy path:

- **the audit failed a correct world.** `listitem` sat in the interactive set,
  so every `actions: []` row was reported as "declares no action" - the live
  party list produced two failures on a world that is right, and N8 (v1.5)
  calls an empty array lawful. The check now applies to CONTROLS
  (`CONTROL_ROLES` / `isControlRole` exported); a dead button still fails.
- **a headless world's eyes were thrown away.** The Synmergia door answers
  `see` with a labeled perception tree (`mode: "structure"`) and gamestruct
  refused it for naming no path/url. **N39** makes it a lawful capture:
  labeled, entries required, never stamped as an image mime, summarized on the
  ring by counts.
- **the battery grew 35 -> 41**: removal totality, snapshot isolation, the
  audit split, the N36 ceilings, the wide ring detail, the headless capture.
- **synmergia PR #214** (feat/gamestruct-1.6): the door now advertises
  `canSee` + `predicates`, refuses an unknown predicate key by name (400), and
  evaluates the core keys (`handle_present`, `handle_absent`, `text_contains`,
  `value_equals`, `summary`); re-pinned to the 1.6.0 tree with `bun.lock` and
  the regenerated embedded bundle.
  CI caught the useful part: the door's wire path **parks** a wait in `_waits`
  and ticks it, so it never enters `wait_for()` -- an unknown key sat out the
  whole timeout and answered 408. The guard now runs at ACCEPT time, in one
  helper both paths call, and a refused predicate carries `kind: bad_request`
  so the door answers 400. Worth remembering for any host that parks waits:
  validate where the wait is accepted, not where it is evaluated.

Gates: `npm test` 240 + 37, `npm run check` 41 checks, version-truth PASS.

### 2026-12-03 - session: 1.6.0 promoted (staging -> main)

- The 1.6.0 post caught up with what shipped: ten rounds, ~fifty defects, the
  second reading's nine, the pass against a correct world (N8 audit split),
  N39 (a blind surface perceives), SPEC v1.8 / N1-N39, 240 + 37 and a 41-check
  battery. Receipts line and front matter corrected with it.
- `staging` fast-forwarded to `main` (44 commits); main's three workflows green
  (Sync staging to main, test, Deploy Docs). The post is live.
- The index row does NOT claim npm: the `v1.6.0` tag is what publishes. Flip it
  to "on npm" once `npm view gamestruct version` answers 1.6.0.
- **1.6.0 is on npm.** The `v1.6.0` tag drove the ladder end-to-end: publish
  (OIDC, 18 s), release (the GH release body extracted from the changelog, the
  served tarball attached, 5m26s), verify (registry `latest` == 1.6.0, the
  tarball's sha512 == the registry integrity, provenance present, the pack
  ladder on the served bytes, 10 s). The index row now says "on npm".

## 2026-12-04q - the audit rounds: an svg is a document, not an image

Six rounds over the shipped 1.6.0, each driven by a probe against the real
library rather than by reading: gaps, edges, bugs, vulns, usability, perf.

**The one that bit.** `see` accepted any `data:image/<type>;base64,` URL (N23),
and `data:image/svg+xml;base64,...` passes that shape test while remaining a
scriptable document: SVG carries `<script>` and event handlers, so a client
that followed the capture ran the world's markup in its own origin. The rule
already refused `javascript:` by name; it now refuses a scriptable image type
the same way, before the shape test, and never hands the URL back. SPEC v1.9,
N23 tightened; a raster capture (png, jpeg, webp, gif, avif, bmp) is untouched,
so no conforming host changes behaviour.

**What held, probed rather than assumed.** Tree: duplicate handle / unknown
parent / missing id throw at the host API (programmer error, not a boundary);
root removal refused; a 20k-deep chain observes; a re-added id is lawful. Act:
unknown handle, undeclared verb, throwing handler, async rejection, closed
bridge all refuse by name; concurrent acts both land. Ring: 100k pushes keep
256 entries in 239ms; a 5000-deep detail is bounded to 108 chars; a cursor
older than the window returns what is left. Events: NaN/negative/huge cursors
return honestly instead of throwing. Prototype pollution: a `__proto__` id and
a `__proto__` JSON key leave `Object.prototype` clean. HTTP: 401 on a missing
or wrong token, 413 over `MAX_BODY`, 400 on a malformed body, 400 over
`MAX_WAIT_MS`, 408 on a wait that cannot be satisfied, 500 by name on a
circular result, 404 on a blind `/see`, no crash on a malformed `%` escape.
MCP: unknown method is `-32601`, a notification is never answered, an unknown
tool is a refused `isError` result, a malformed line is an error not a throw.
Embedded: a blind facade refuses, an async capture is awaited, the bundle has
no `</script` and no `eval`. TUI: control characters are stripped before a
terminal sees them (an escape sequence in a world's name cannot drive the
user's console). N13 tool names are injective and inside 64 chars; N34 refuses
to match an unknown key (it times out, as the rule says); N35 parks and
`approve`/`reject`/double-approve/unknown-token all behave; a parked approval
dies with its subtree (N9). `rowsToTree` survives duplicate ids, cycles, self
parents, unknown parents, an empty list and a 50k chain (90ms).

**Perf, measured.** 20k nodes: 17ms to add, 19ms to observe, 21ms to stringify
(4.8 MiB payload), 1k acts 4ms. The payload is the one number worth watching:
`observe()` has no paging by design (N2), so a world past ~10k nodes is
serializing megabytes on every poll. Not a defect - a ceiling to know about.

**The second one, found by pressing on the first.** The script-URL guard was a
prefix test on the raw string, so `" javascript:alert(1)"`, `"\njavascript:..."`,
`"\tjavascript:..."` and `"java\nscript:alert(1)"` were all accepted, and so was
`"  data:text/html;base64,..."`. A browser strips leading C0 controls and
spaces before parsing a URL and removes tabs/newlines inside a scheme, so every
one of those is live. A capture URL is now refused if it carries leading or
trailing whitespace or any C0/DEL character -- refused, not trimmed, because
trimming launders the intent and hides it from the check.

**Gates.** 244 + 37 pass, `npm run check` 41, packs 10/10.

## 2026-12-04r - the gate that could not reach the door

The theme pass landed (coreforge 1.1.1, 12 PRs) and the library came through
untouched, so this round aimed at the surfaces the theme pass created and at
the one integration path the last round never tried: a door that asks for a
token.

**The finding that matters.** `gamestruct audit --door` built its `DoorClient`
without `opts.token` -- and had no `--token` flag at all. So the audit law
(N30/N31) could not run against a token-gated door: it got `401`, called it
`2 unreachable`, and a CI gate built on it would have been green only because
it never looked. synmergia's L4 work (per-principal tokens, a proxy in front)
makes that the normal shape of a door, not an edge case. The token now rides
through to the client, `--token` exists on `audit`, and both `audit` and `mcp`
fall back to `GAMESTRUCT_TOKEN`.

**The habit, not just the flag.** A long-lived MCP server publishes its argv in
`ps` and `/proc/<pid>/cmdline` for the whole session, so `--token` is the worse
of the two forms. The env var is documented first, in the help and in
`docs/cli.md` / `docs/bindings.md`.

**The parser.** `--token --name x` silently took `"--name"` as the token. A
value flag that is last, or followed by another known flag, is now a named
usage error (exit `2`) in both `audit` and `mcp`.

**The site.** `npm run build:web` builds 8/8 pages clean, and the prerender's
SEO audit had one standing warning: `/what`'s description was 166 characters
against a 70-165 band. Trimmed to 162; the build now reports `0 failures, 0
warnings`.

**What held.** Every one of the 24 export subpaths resolves from a PACKED
install (`npm pack` -> install -> import), the packed tarball carries only
`bin/`, `lib/`, `packs/`, `SPEC.md`, `LICENSE` and the two docs, the bin runs
from that install and passes its own 41 self-checks, every subpath the docs
name exists in the map, the browser-facing entry (`embedded`) has no `node:`
import in its closure, `coreforge sync` is idempotent (a second run leaves the
tree clean), and the CLI exit codes are honest across misuse (`0` help, `2`
usage, `1` unknown verb).

**Gates.** 248 + 37 pass, `npm run check` 41 + packs 10/10, web build 8/8.
