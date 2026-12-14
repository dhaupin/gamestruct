---
permalink: cli/
layout: default
title: The CLI
description: gamestruct check, audit, doctor, mcp, predicates, and tui - the self-checks, the wire audit, the both-lanes demo, the MCP server, the wait vocabulary, and the terminal host.
nav_order: 7
---

# The CLI

gamestruct ships one command with the verbs below. `gamestruct help` prints the list.

## gamestruct doctor

Builds a demo surface, then prints **both lanes** for it and runs the a11y
audit. It is the truth battery: it never claims a surface is accessible - it
*shows* you the screen-reader text, the MCP tool catalog, and the audit result.

```bash
npx gamestruct doctor
```

```text
=== HUMAN LANE (what a screen reader reads) ===
[*] region "demo"
[ ]   button "Start game" {activate}
[ ]   slider "Volume" =50 {set_value}
[ ]   checkbox "Mute" [ ] {activate}
[ ]   status "Ready"

focus order: ui:start -> ui:volume -> ui:mute

=== AGENT LANE (what an MCP client auto-wires) ===
  act__ui_3a_start  - Perform "activate" on button "Start game"
  act__ui_3a_volume  - Perform "set_value" on slider "Volume" (current: 50)
  act__ui_3a_mute  - Perform "activate" on checkbox "Mute"

a11y audit: clean
```

## gamestruct check

Runs the bridgeworks' own self-checks: the tree, both lanes, all three bindings
(HTTP, MCP, embedded), and the invariant that the SAME handle drives both lanes.

```bash
npx gamestruct check
```

Exit 0 when every check passes, 1 otherwise. It is wired into `npm run check`,
so it runs on every `prepublishOnly`.

## gamestruct audit

Audits a **live** surface, not a demo: it walks the tree the door actually
serves and reports what a screen-reader user would hit - a control with no
accessible name, a focusable node that does nothing, a duplicate handle. This
is the name laws (N30) and the audit runner (N31) over a wire.

```bash
gamestruct audit --door http://127.0.0.1:3789
gamestruct audit --door http://127.0.0.1:3789 --json
gamestruct audit --door http://127.0.0.1:3789 --token <t>   # or GAMESTRUCT_TOKEN
gamestruct audit --embedded ./dist/embedded.mjs
```

A door that answers `401` is unreachable to the audit (`2`), so a token-gated
door needs its token: `--token` works, but `GAMESTRUCT_TOKEN` is the better
habit - argv is visible to every user on the host for the life of the process.

Exit `0` clean, `1` when the audit found problems, `2` when the door is
unreachable or serves no surface. The surface is taken from the door in this
order: SPEC `nodes`, the host's own `--map-nodes <module>` fold, then the flat
`rows` a v1.5 door serves (folded with the same N32 fold every other client
uses, so the audit sees the static labels and live regions too).
`--wait-for '<json>'` settles before auditing; `--allow-duplicate a,b` excuses
one exact duplicate pair you have decided is lawful.

## gamestruct predicates

Prints the `wait_for` vocabulary every conforming door evaluates (N34):
`handle_present`, `handle_absent`, `text_contains`, `value_equals`,
`role_present`, `event`, `summary` - plus the note that a door may also match
any shallow top-level snapshot field. `observe()` advertises the exact set a
particular door supports (N29), so a client can check before it waits.

```bash
gamestruct predicates
gamestruct predicates --json
```

## gamestruct tui

Renders a surface to the terminal and drives it with keys - the human lane on a
device with no pointer. `tab` (or `j`/`down`) walks the focus order, `enter`
runs the focused node's default action (a button activates, a slider takes a
value), and `q`/`esc` quits. On a TTY it runs interactively; on a pipe it
prints one frame and exits, so CI can read it.

With `--door` it renders the DOOR's current surface instead of the built-in
demo, so a blind user on a text console drives the real world. The frame is
built with the same resolver every other client uses: a door that serves SPEC
`nodes`, a world door folded with `--map-nodes`, and a v1.5 `rows` door all
render identically. `r` re-reads the door, and an act re-reads on its own, so
the frame is never a snapshot the door has moved past. The focus follows its
handle when the handle survives.

```bash
npx gamestruct tui
npx gamestruct tui --door http://127.0.0.1:3789
npx gamestruct tui --door http://127.0.0.1:3789 --map-nodes gamestruct/adapters/synmergia
npx gamestruct tui --door http://127.0.0.1:3789 --wait-for '{"in_world":true}'
```

Exit codes: **0** rendered (or quit), **2** unreachable, or a surface that
describes nothing (no `nodes`, no `rows`, and no `--map-nodes` fold). A door
that cannot be read is never a blank screen pretending to be a surface.

## gamestruct mcp

Serves a RUNNING door as an MCP server on stdio, so a host needs no sidecar of
its own. Messages are newline-delimited JSON-RPC; logs go to stderr.

```bash
gamestruct mcp --door http://127.0.0.1:3789
gamestruct mcp --door http://127.0.0.1:3789 --map-nodes gamestruct/adapters/synmergia
gamestruct mcp --door http://127.0.0.1:3789 --map-nodes ./lib/adapters/synmergia.mjs
gamestruct mcp --door http://127.0.0.1:3789 --wait-for '{"in_world":true}' --timeout 30000
```

`--map-nodes` folds a world door's own snapshot (a flat `actions[]` list) into
the tree; omit it when the door already serves SPEC `nodes`. It takes a PATH
or a PACKAGE SPECIFIER, so the documented adapter is reachable by name and a
host does not need a hop file: the value is a path when it exists (or starts
with `.`, `/` or `file:`), a specifier otherwise. `--wait-for`
settles on a field-match predicate before serving (a game that is still
booting). The door must be reachable at startup: an unreachable door exits
`2` with a named reason instead of serving a stream of errors.

## gamestruct bundle-embedded

Derives the classic-script IIFE a page needs for the embedded binding (the
client half only), from the installed package. The output is deterministic, so
a host's drift guard is a byte compare; `--check` exits 1 when the committed
file has drifted.

```bash
gamestruct bundle-embedded --out web/shared/gamestruct-embedded.js
gamestruct bundle-embedded --out web/shared/gamestruct-embedded.js --check
```

The IIFE assigns `GamestructEmbedded` (override with `--global`) and carries
`createFacade`, `createDoor`, `PRIMITIVES` and the version. It refuses module
syntax it cannot carry rather than emitting a bundle that silently lost a
binding.

## version / help

```bash
npx gamestruct version
npx gamestruct help
```

## The shell's own verbs

gamestruct is stamped from coreforge, and the shell's verbs - `create`, `sync`, `build`, `update`, `check`, `doctor` - are documented on [the shell's CLI page](/gamestruct/shell-cli/). This page is gamestruct's own command surface.
