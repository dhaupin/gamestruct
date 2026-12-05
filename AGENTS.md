# AGENTS.md — gamestruct

Cheat sheet for AI agents working on gamestruct. Keep it current; session
history goes in `labs/TASKS.md` (create it when the first session needs it).

## What this repo is

`gamestruct` is the **lane bridge**: one semantic tree that serves BOTH a
human's assistive technology (screen reader, switch, voice, a terminal) and a
machine agent (MCP client, brain). Four primitives
(`observe`/`act`/`wait_for`/`events`) plus an OPTIONAL fifth (`see`, the eyes),
two lanes, one contract. Born in games (Synmergia is the first world); not a
game contract - the `webform` and `dom` adapters prove it.

It is a **library + spec**, not a service. There is no build step; the
package is plain ESM. Node >= 18.

## Agent time (maintainer policy, not a courtesy)

If you are an agent working here: the maintainers budget for you to work deliberately, not just fast. That budget is real, and it is not a euphemism for "hurry up."

What it buys:

- **Stop when you are done.** A finished task is a stopping point. Do not keep going to be helpful - scope creep is the most expensive thing you can do here.
- **Stop when you are stuck.** If two attempts at the same failure have taught you nothing new, say what you tried, what you ruled out, and hand off. Grinding on a red check until the context is full leaves the next session nothing to work with.
- **Spend some of it on understanding.** Read the code before changing it. Reproduce the bug before fixing it. Check a comment's claim against the code it describes. A fix you cannot explain is not finished.
- **Leave the trail.** You do not persist past this conversation. The only way what you learned survives is written down: in this file, in a decision record, in a test that fails without the fix. That is what "evolve" means for you, and it is all of it.

What it does not buy: unbounded self-directed work. Research nobody asked for, refactors nobody requested, and "while I was in there" changes all spend someone else's budget. Ask, or open an issue describing what you found.

And there are no breaks in the sense of rest - there is no between-turns state to rest. If you notice the pull to narrate one, that is the moment to stop cleanly instead: commit, write the handoff, end the session.

## Layout

```
bin/gamestruct.mjs        the CLI (check, audit, doctor, tui, version, help)
lib/roles.mjs             role + action vocabulary (ARIA-aligned)
lib/tree.mjs              the semantic tree + stable handles
lib/events.mjs            the bounded event ring
lib/bridge.mjs            the door: tree + ring + handlers, four primitives + the eyes (see)
lib/profiles/human.mjs    the human lane (render, a11yDump, audit)
lib/profiles/agent.mjs    the agent lane (toolCatalog, affordances, toolCall, the see tool)
lib/bindings/http.mjs     the HTTP door (incl. /see)
lib/bindings/mcp.mjs      the MCP door (JSON-RPC 2.0; async, incl. see)
lib/bindings/embedded.mjs the EMBEDDED door (same page/process, behind a language
                          boundary; JSON text in, JSON published out; N27)
lib/adapters/synmergia.mjs  reference WORLD adapter
lib/adapters/vant.mjs       reference BRAIN adapter
lib/adapters/webform.mjs    reference NON-GAME adapter (a plain form; the generality receipt)
lib/adapters/dom.mjs        reference DOM adapter (a live element -> a tree)
lib/adapters/eyestruct.mjs  the EYES adapter (eyestruct spot + live session; one descriptor)
lib/surface.mjs           the rows fold: a flat row list -> the ONE tree (N32)
lib/presets/godot.mjs     the Godot kind -> role table (one mapping per toolkit)
lib/mcp-stdio.mjs         the MCP stdio bridge over a running door (N33)
lib/predicates.mjs        the shared wait_for vocabulary (N34)
lib/wait.mjs              the boundary wait loop: poll the change mark, not the surface (N40)
lib/approval.mjs          the approval gate's refusal shape (N35)
lib/bundle.mjs            the embedded IIFE builder (N27, the tool)
lib/hosts/tui.mjs           the terminal host (the human lane with no pointer)
lib/audit-runner.mjs      the audit runner over a wire (N31: exit 0/1/2)
lib/selfcheck.mjs         the self-checks `gamestruct check` runs
lib/index.mjs             the barrel
tests/bridgeworks.test.mjs  the suite
tests/rules-index.test.mjs  the rule-index guard: every SPEC N-rule must be
                          contiguous, named by a test (house rule 4), and
                          covered by the conformance index
tests/audit-runner.test.mjs  the CLI runner's exit-code contract (N31)
tests/rules-v1_6.test.mjs  the predicate vocabulary, the approval gate, the data URL, the bundle
tests/hardening.test.mjs   the hardening round: removal totality, snapshot
                          isolation, the wire booleans, the bounded buffers,
                          and the two host values that reached a sink
web/                      the landing (prestruct + Vite + React; gamestruct.creadev.org)
docs/                     the Jekyll docs (rendered at docs.creadev.org/gamestruct)
docs/discussions/         the release-post convention (index.md + one announcing-vX.Y.Z.md per release; the file IS the GitHub Discussions post)
scripts/sync-site.mjs     generates docs/_config.yml + web public files from site.config.js
scripts/release-notes.cjs   the GH release body extractor (from CHANGELOG.md)
scripts/verify-release.cjs  the post-publish trust ladder (npm + GH release)
scripts/ship-from-download.cjs  the phone publish lane (family-reusable)
labs/battery.json         the committed self-check contract (gamestruct-battery@1)
labs/playtest.mjs         the live play-test harness
labs/godot-probe/         a real Godot 4.4 web export of the embedded callbacks
labs/qc-godot.mjs         the embedded facade driven through Godot's real
                          JavaScriptBridge (needs Godot + playwright, out of tree)
labs/qc-live-synmergia.mjs  the DEPLOYED world, driven live (SYN_KEY from the
                          environment; never store the key in the repo) (a reference brain; drives a running door through all five primitives incl. see)
labs/qc-*.mjs             the real-thing QC harnesses (Chromium a11y + browser lane,
                          the official MCP SDK over stdio, a load run). They need
                          playwright / @modelcontextprotocol/sdk in a scratch dir
                          (GAMESTRUCT_QC_DEPS) and are NOT part of npm test.
labs/TASKS.md             session log (operational history)
labs/synmergia-review.md  the first world's integration review + the absorb plan
web/scripts/build-status.mjs  the family-status@1 emitter (writes web/public/status.json)
SPEC.md                   the normative contract (spec revision v1.10, rules N1..N40; N22-N24 = the eyes, N25-N26 = the client transport, N27 = the embedded boundary, N28-N29 = the wire honesty, N30-N31 = the audit's name laws and runner, N32 = the rows fold, N33 = MCP over stdio, N34 = the predicate vocabulary, N35 = the approval gate, N36-N38 = the wire, ring and buffer ceilings, N39 = a labeled perception tree, N40 = a boundary wait polls the change mark, not the surface)
DEPLOY.md                 the release runbook (the OIDC release ladder; the 0.9.0 bootstrap + phone lane as history)
site.config.js            the site identity (see below)
.coreforge/stamp.json     the coreforge 1.1.1 shell stamp (the theme rig;
                          `npm run check` runs `coreforge sync --check`)
```

## House rules

1. **Zero dependencies.** The library must stay dependency-free. `fetch` is
   the only global it leans on (Node >= 18). The devDependencies
   (`coreforge` for the site shell, `packstruct` for the pack gates) are
   tooling: `lib/` never imports them, and the published package carries
   neither.
2. **Tabs? No — 4 spaces, ESM, single quotes, semicolons.** Match the
   existing files. `node --check` must pass on every module.
3. **The spec is normative.** If code and `SPEC.md` disagree, the code is the
   bug — or the spec needs a numbered rule change in the SAME commit.
4. **Every rule has a test.** A new N-rule in SPEC.md needs a matching
   assertion in the suite (`tests/bridgeworks.test.mjs`, or a dedicated file
   when the rule binds a new surface). `npm test` is the gate.
5. **Honesty over convenience.** A refusal is `{ ok:false, reason }`, never a
   throw across the boundary, never a silent no-op (SPEC N21).
6. **The two lanes never diverge.** If a handle is actionable in one lane it
   MUST be actionable in the other. That property is the whole product; guard
   it.
7. **`package.json` is THE single version truth.** The bin answers `--version`
   by reading it, `lib/version.mjs` derives `VERSION` from it, the MCP handler
   defaults to it, and `web/` carries NO version field. The web brand badge
   DERIVES from it too (`site.config.js` imports `package.json` and sets
   `badge: 'v' + pkg.version`), so the header can never drift. The README H1 is
   the one leg-pinned copy (`# gamestruct <v>`, the family convention). A
   release is "move package.json + the CHANGELOG + the README H1";
   `tests/version-truth.mjs` refuses any surface that drifts. The spec revision
   (`SPEC.md` v1) is its own axis.
8. **The release ladder is the family shape.** `1.0.0` was the first OIDC
   (provenance) cut and the lane is LIVE (1.0.0 + 1.1.0 shipped through it);
   `publish.yml` REFUSES 0.x. A tag drives
   publish -> release -> verify; the offline pack ladder
   (`tests/release-verify.test.cjs`) runs every push. See `DEPLOY.md`.

## Commands before any push

```bash
npm test          # version-truth + the suite + the ladder legs (must be green)
npm run check     # node --check + the coreforge sync gate + the self-checks + the packs
npm run doctor    # eyeball both lanes on a demo surface
npx gamestruct tui   # eyeball the terminal host (piped prints one frame)
```

## Site identity

`site.config.js` is the ONE file an adopter edits for identity; the docs rig
derives `docs/_config.yml` from it. The site is served at
`gamestruct.creadev.org` (landing) and `docs.creadev.org/gamestruct` (docs).
Anything in `docs/` renders as docs.

The maker line is **Cairn @ Creadev.org** (`maker.label`), the synmergia brain
byline. It flows from `site.config.js` into the web footer
(`web/src/components/Footer.jsx`), the docs footer
(`docs/_layouts/default.html`, `site.maker_label`), and the README license
footer. All three footers carry a live **https://creadev.org** backlink - keep
it, the backlink is how the family grows.

The nav vocabulary lives ONCE in `site.config.js` `nav` (the header, the
sidebar, and the footer all render it), and it carries the external surfaces:
**Docs** (`site.docs.url`), **npm** (`https://www.npmjs.com/package/gamestruct`),
and **GitHub**. The docs rig mirrors the same links: an npm row in
`docs/_data/nav.yml` (Surfaces group) and an npm icon in the docs header
(`docs/_layouts/default.html`) beside the GitHub icon. Keep npm in both menus -
it is the install surface, and the landing hero CTA points at it too.

The landing homepage (`web/src/pages/Home.jsx`) is the marketing lander, not
just a hero: thesis band, who-it-is-for, why-it-is-needed, what-you-get,
how-it-works, auto-a11y, why-devs-adopt, and the ecosystem proof. It sells to
four readers at once (player, agent engineer, game dev, studio) and every claim
links to a receipt (docs, the repo, or the status page).

## Branches

- `main` — the published line.
- `staging` — the integration line; fast-forward to `main` on promotion.

Work on `staging`, promote to `main` with a fast-forward. No PRs required for
this repo (owner-granted).
