---
permalink: discussions/announcing-v1.6.0/
layout: default
title: Announcing gamestruct v1.6.0
description: gamestruct v1.6.0 - the agent lane becomes a first-class consumer (predicates, approvals, bounded eyes, an audit runner), after ten rounds of trying to break it. The file IS the announcement.
version: 1.6.0
---

# gamestruct v1.6.0

gamestruct is one semantic tree that serves both a human's assistive technology and a machine agent: the same state, the same actions, through one door. v1.6.0 is the release where the agent side stopped being "the tree, for a robot" and became a consumer the contract takes seriously.

```bash
npm i -g gamestruct
```

## What an agent needed that the tree did not have

Five things, and each one is a numbered rule now.

**A vocabulary for waiting.** `wait_for` used to take a predicate and hope both ends agreed what it meant. N34 names the core keys (`handle_present`, `text_contains`, `value_equals`, `role_present`, `name_matches`, `gone`, plus a clock), `observe` advertises the set it supports, and `gamestruct predicates` prints it. A remote predicate is data on the wire, never a function that quietly does not exist.

**A way to say "not without me".** N35 is the approval gate: a verb a host gated refuses with `{ ok: false, reason: 'approval required', approval: { token } }`, the host decides, and the decision lands on the ring as an event. The refusal is a value, not an exception, and it carries everything a client needs to come back.

**Eyes without a filesystem.** A browser surface has no directory to write a PNG into. N23 lets `see` return a bounded `data:image/<type>;base64,…` URL - refused by name over 2 MiB, never truncated, never re-encoded - so the fifth primitive works on the web as well as on a desktop.

**One build step for a language boundary.** `gamestruct bundle-embedded` emits the classic-script IIFE a wasm/FFI host needs (N27), so a Godot export or a native addon gets the same door without a bundler.

**An audit you can run against anything running.** `gamestruct audit --door <url>` (N31) walks a live surface and reports what a screen-reader user would hit: an unnamed control, a focusable node with nothing to do, a duplicate handle. Exit 0 clean, 2 with problems, and `--json` for a CI job.

Plus two structural ones from earlier in the line: N32 lets a world describe its surface as a flat row list and the contract folds it, and N33 serves MCP over stdio from a running door.

## Then we tried to break it, for ten rounds

A release that only proves the happy path is a press release. So the last stretch was adversarial: read every surface, fuzz the boundaries, then run the thing for real - a real Chromium, the official MCP SDK over stdio, and a load run.

The real tools earned their keep. **Chromium found that the client could not talk to a door from a browser at all** - the default transport captured the global `fetch` unbound, so every request died with `Illegal invocation`. Node never notices that. The same run compared our tree against Chromium's own computed accessibility tree and found that a `placeholder` outranked a real `<label for>`, that a table's `<caption>` was ignored, and that headings carried no level. A real screenshot through the eyes then showed the ring retaining every capture - 256 entries of a 2 MiB data URL is half a gigabyte, re-serialized on every poll.

Other rounds found the quieter kind: tool names that two handles could share, an ambiguous name resolved to an arbitrary node, a `NaN` that reached the wire as `null`, an embedded facade that answered `ok: true` for a door that never ran, a client that hung instead of refusing.

One round looked for something the first seven were too close to see: **the tree could only grow**. `handle_absent` had been a core predicate since v1.6, and there was no way to make anything absent - a dead enemy stayed in the tool catalog and the tab order for the rest of the session. `bridge.remove(handle)` now takes a node out of both lanes at once, with its handlers and parked approvals, and moves a focus inside it to the nearest survivor. The same round made "every rule has a test" machine-checkable instead of a house rule - it found 22 rules nobody had cited - and took the embedded binding out of the fake-bridge business by exporting a real Godot 4.4 project and driving the shipped facade through Godot's actual `JavaScriptBridge` in Chromium. Eleven checks, one real wasm boundary.

**Then a second reading of every surface** found nine more, each confirmed with a probe before it was touched: a removed subtree that kept its handlers and parked approvals alive, a row fold and a node list that disagreed about a missing `actions`, a `?full=false` that arrived as the string `"false"`, an MCP transport that answered notifications, an `observe()` that handed out its live nodes, a ring bound that counted keys but not bytes, two unbounded buffers, and two host values that reached a sink - a DOM id into a selector, a node name into a terminal escape.

**The last pass ran the tool against a world that was already correct**, and that is where the audit failed. `listitem` and `option` sat in the interactive set, so every read-only row - a party list, a quest log - was reported as "interactive node declares no action", when N8 has always called an empty `actions` array lawful. The check now asks whether the node is a *control*, and a dead button still fails. The same pass found a headless world's eyes being thrown away: the first world's door answers `see` with a labeled perception tree - the world and the UI, by the same handles `act` takes - and gamestruct refused it for naming no path. N39 makes that a lawful capture, so a server with no renderer can still show an agent what it is looking at.

All told, ten rounds, about fifty defects, each one pinned by a regression test. The suite is 240 + 37 now, the battery is 41 checks, and the browser/MCP/load/Godot harnesses live in `labs/` where you can run them yourself.

## Three things the first world asked for

Synmergia - the Godot MMORPG that is this contract's first world - drove the last two, and both were holes a client could fall into without a bug anywhere.

**A handle says what it takes.** A live play-test found a client had to guess: `observe()` listed actions but never said which verbs each one accepted, and `act()` answered `ok: true` to a verb that did nothing. The door now publishes `verbs` per action (`["set_value"]`, `["activate"]`), the adapter wires exactly the declared set (N9) and keeps the role-derived fallback for doors that predate the field, and `act()` refuses an undeclared verb by name. A refusal you can read beats a success that lies.

**The eyes can borrow a page.** `see` had two modes and only one worked out of the box: URL mode shelled `eyestruct spot`, while session mode asked the adopter to write the capture. eyestruct 1.4.0 closed the gap with `spot --session <cdp-endpoint>` - connect to a browser already showing the page, take one frame, disconnect without closing it - so both modes are now the same `spot`. `createSeeAdapter({ session })` binds the live page once, which is what lets an agent's `see({ label })` see a running canvas without ever naming an endpoint. The wasm probe proves it in CI: it drives the client to the world by stable handle, hands its own DevTools port to eyestruct, and the frame (the world, not a menu) rides the job as an artifact.

**A door can say what it can do.** The world already knew: it had eyes, and it evaluated a fixed set of wait keys. A client had to guess both. `observe()` now carries `canSee` and `predicates`, the latter from the same list the evaluator reads, and an unknown key is refused by name (HTTP 400) instead of waiting out a timeout it could never satisfy. The world's own CI caught the sharp edge: its wire *parks* a wait and ticks it, so the check belonged where the wait is accepted, not where it is evaluated. That is the kind of bug a second reading finds and a spec sentence prevents.

## The contract

`SPEC.md` is v1.8: rules N1-N39, additive on top of v1.7. Two are new - N38 bounds the two buffers that had no ceiling (a stdio line, a client's response), N39 lets a blind surface answer a labeled perception tree - and seven existing rules were tightened where the code made a claim it did not keep. A door that serves HTTP or MCP, never gates a verb, and never captures a frame is conformant exactly as it was. The bounding rules (N36 the wire, N37 the ring, N38 the buffers) bind the reference bindings; a host with its own transport inherits them by copying.

## Receipts

- [The spec](https://docs.creadev.org/gamestruct/SPEC/) - N1-N39
- [The docs](https://docs.creadev.org/gamestruct/) - the adapters, the lanes, the bindings
- [The repo](https://github.com/dhaupin/gamestruct) - `labs/qc-*.mjs` are the real-thing harnesses
- [The status page](https://gamestruct.creadev.org/status) - the battery, generated

If you build a door - a game, a form, a kiosk, a checkout - tell us what it taught you. The rules came from the ones that already exist.
