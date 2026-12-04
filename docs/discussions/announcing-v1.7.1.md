---
permalink: discussions/announcing-v1.7.1/
layout: default
title: Announcing gamestruct v1.7.1
description: gamestruct v1.7.1 - the reference eyes adapter answered a capture without saying it was an image or which lane took it, so a client that branches on mode read the family's own frame as neither.
version: 1.7.1
---

# gamestruct v1.7.1

A patch release with one fix, found by doing the thing the contract asks for: switching a world's door and its browser rig onto the same capture adapter.

```bash
npm i -g gamestruct
```

## Two lanes, one artifact, two shapes

N39 tells a client to branch on `mode` before treating a `see` answer as an image: a headless surface answers `{ mode: "structure", world, ui }` instead of inventing a frame, and the label is what keeps it from passing as a photograph. A door that captures its own renderer has always answered `mode: "image"`.

The reference adapter did not. `createSeeAdapter` returned `{ ok, mime, path, url, bytes, width, height }` - no `mode` at all. A client that branches on `mode` (which is what the spec instructs) read the family's own capture as neither an image nor a structure. Nothing broke, because every client so far checked `path`/`url` first; the descriptor was simply not the contract it claimed to be.

It surfaced the honest way. Synmergia's door captures through the engine and its browser rig captures through eyestruct, and the issue that asked for "one capture" was blocked on exactly this: the two lanes returned different shapes for the same artifact, so a frame taken by one could not be recognized by the other's reader without a second normalizer - the drift the adapter exists to prevent.

## The fix

- `createSeeAdapter` stamps `mode: "image"` on every capture it returns, spot and session alike.
- It also stamps `provider`: `eyestruct` when `spot` took the frame, `session` when the host's own capture did, and the host's own value when it names one. Two frames of one surface are now distinguishable by shape alone, without guessing from the path.

`SPEC.md`'s reference-implementation paragraph says both, and the adapter's tests assert both - including that a host-injected session capture is not labelled `eyestruct`.

## What it cost

Nothing downstream: an additive field on a descriptor is not a breaking change, and a door that never binds the adapter is untouched. The suite is 264 + 37, the battery 42 checks, and the fix is pinned by three assertions in `tests/eyes-adapter.test.mjs`.

## Receipts

- [The spec](https://docs.creadev.org/gamestruct/SPEC/) - N22-N24, N39, unchanged in revision
- [The adapter](https://github.com/dhaupin/gamestruct/blob/main/lib/adapters/eyestruct.mjs) - `normalize()`
- [The repo](https://github.com/dhaupin/gamestruct) - `tests/eyes-adapter.test.mjs`

If you read a `see` descriptor in your own client, branch on `mode`. That is now true of every capture this family emits.
