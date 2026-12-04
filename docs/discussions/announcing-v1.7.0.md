---
permalink: discussions/announcing-v1.7.0/
layout: default
title: Announcing gamestruct v1.7.0
description: gamestruct v1.7.0 - the first world's door was already telling the truth, and three of our clients could not read it. One resolver, a terminal that drives a real door, and the eyes over rows.
version: 1.7.0
---

# gamestruct v1.7.0

gamestruct is one semantic tree that serves both a human's assistive technology and a machine agent: the same state, the same actions, through one door. v1.7.0 is the release where the door's own words were taken at face value - and where the human lane stopped being a demo.

```bash
npm i -g gamestruct
```

## The door was already right

Synmergia - the Godot world this contract was born in - describes its surface the way the spec has allowed since v1.5: a flat `rows` list. Every row carries an id, a role, a name, the verbs it accepts, and whether it is a live region. It is the richest description the contract has, because it is the only one that carries the static labels, the progress bars and the live regions a screen reader spends its day in.

Three of our clients could not read it.

`gamestruct audit --door` said "observe served no nodes". `gamestruct mcp --door` said the same. The client's `catalog()`, `find()` and `pursueOne()` said it too. Each had its own hand-written ternary - `mapNodes ? mapNodes(snap) : snap.nodes` - and each answered a rows door with a shrug. The workaround that grew in the world's repo, a one-line hop module that folded rows into nodes so the documented flag could be used, was a symptom with a file name.

The question "what is this door's surface?" now has one answer. `surfaceNodes(snap, mapNodes)` folds a host's own shape when the adapter supplies one, takes SPEC `nodes` when the door serves them, and folds `rows` with the same N32 fold every other client uses. Five call sites ask it, and a door that serves `nodes` gets the identical report and the identical tool list it got before. No rule moved; the implementation caught up with the contract.

`--map-nodes` and `--embedded` also accept the module the docs actually name. `gamestruct/adapters/synmergia` was being resolved as a relative path, `./gamestruct/adapters/synmergia`, so the documented adapter was unreachable from the documented flag without a hop file. A value is a path when it exists (or starts with `.`, `/` or `file:`), a package specifier otherwise.

## The human lane could only drive a toy

The terminal host is the human lane on a device without a pointer: a keyboard, a switch, a text console over SSH. It rendered the built-in demo, and it drove the built-in demo, and that was the whole of it. The agent could reach the world; the human on a text console could reach a mock.

`gamestruct tui --door <url>` renders the door's current surface through the same resolver as every other client - nodes, a `--map-nodes` fold, or a rows fold - and drives it with the same handles the agent's tool catalog exposes. `--token`, `--wait-for` and `--timeout` come with it, so a gated world is reachable. On a pipe it prints one frame and exits 0, so CI can read the human lane too; an unreachable door or a snapshot that describes nothing is exit 2 with a named reason, never a blank screen pretending to be a surface.

Three things had to become true first, and each was a real defect rather than plumbing.

A keypress over a wire is now awaited. `key()` returned the raw act result, so a door's promise read as `{ ok: false }` and the frame repainted before the door had answered - a terminal that lied about every action.

`run(refresh)` re-reads the door. A bridge rebuilt from a door is a copy of the last snapshot, so `r` re-observes, and an act re-observes on its own; the focus follows its handle when the handle survives the change.

And enter on a fresh surface acts on the first control. A new bridge starts focused on the root - a region, which accepts no verbs - so the first keypress on any surface was a refusal. A removal can leave the focus on a node that is gone; the same fallback covers it.

## The eyes over rows

A rows door that reports `canSee` advertises the `see` tool in the client's catalog as well as over JSON-RPC, and the call lands on the door's own `/see`. Two doors onto one surface, one answer. The frame a sighted agent captures and the frame a human reads are the same surface, described twice.

## What this release is not

No new rules. `SPEC.md` is unchanged at v1.8, and the bounding rules (N36 the wire, N37 the ring, N38 the buffers) are untouched. Everything here is N32, N33 and the two-lane promise being honoured by code that had quietly stopped honouring them - which is the failure mode a contract is least able to catch on its own.

The suite is 264 + 37, the battery is 42 checks, and the new legs drive a live stub door through the published CLI: a rows door, a nodes door, a world door through the package-specifier adapter, an unreachable door, a door that describes nothing, and a keypress that has to wait for the answer.

One smaller thing earned its keep. Adding a self-check went green locally and red in CI, because `labs/battery.json` is the committed contract the status emitter reconciles against and an unlisted check reads RED. That reconcile only ran in the Cloudflare build. `tests/status.test.mjs` now runs the same rule at `npm test`: every live check is listed, every listed check is live, and no name appears twice.

## Receipts

- [The spec](https://docs.creadev.org/gamestruct/SPEC/) - N1-N39, unchanged
- [The CLI](https://docs.creadev.org/gamestruct/cli/) - `tui --door`, `audit --door`, `mcp --door`
- [The repo](https://github.com/dhaupin/gamestruct) - `tests/tui-remote.test.mjs` drives the published binary
- [The status page](https://gamestruct.creadev.org/status) - the battery, generated

If you run a door, point `gamestruct tui --door` at it and read the frame. If a row is missing, that is a bug in the door or in us, and we would like to know which.
