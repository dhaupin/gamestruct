---
permalink: ci/
layout: default
title: CI
description: Put the a11y gate and the eyes in a pipeline - one needs no browser, the other does.
nav_order: 8
---

# CI: the gate that needs no browser, and the eyes that do

Two checks belong in a pipeline. They have different weights, and neither one
pretends to be the other.

## The a11y gate (no browser)

`gamestruct audit` applies the human lane's audit law to a live surface: a
running HTTP door, an embedded facade, or an in-process bridge. No browser, no
screen reader, no human.

```yaml
- run: npm i -D gamestruct
- run: node server.mjs &
- run: npx wait-on http://127.0.0.1:3789/health
- run: npx gamestruct audit --door http://127.0.0.1:3789 --json
```

The exit code is the contract: **0** clean, **1** audit failures (one line per
node, keyed by the handle), **2** unreachable or no nodes. A dead connection can
never read as a passing audit. `--json` prints the report a pipeline reads;
`--wait-for '{"in_world":true}'` settles a surface that needs a moment.

The checks are the six in the [human lane](/human-lane/): `unnamed`,
`glyph-name`, `placeholder-name`, `duplicate-name`, `dead-action`,
`disabled-action`. The last two are the bridge's own honesty, not a guess about
the pixels.

## The eyes (a browser)

`see` is optional (SPEC N22-N24). Bind the reference adapter and a surface has
eyes; bind nothing and it refuses honestly and lists no `see` tool.

```js
import { Bridge } from 'gamestruct';
import { createSeeAdapter } from 'gamestruct/adapters/eyestruct';

const see = createSeeAdapter({
    // URL mode: the default spot shells `eyestruct spot --json <url>`.
    // Session mode: hand over the live page's own pixels.
    captureSession: async (session, opts) => ({
        png: await page.screenshot(),
        width: 1280,
        height: 800,
    }),
});

const bridge = new Bridge({ name: 'hud', see });
await bridge.see({ url: 'http://127.0.0.1:8080/' });      // URL mode
await bridge.see({ session: 'world' });                  // live session
```

The adapter emits the descriptor eyestruct's `spot` receipt normalizes to -
`{ ok, path, url, mime, bytes, width, height, elements }` - and names session
artifacts in eyestruct's own shape
(`labs/.eyes-candidates/spot-<host>__<slug>_<ts>.png`). A frame captured by
either lane is interchangeable, so a CI baseline and a live-session look are
the same kind of object.

Why a session mode at all: a canvas whose state is a journey (menu, register,
lobby, world) is not addressable by URL. The session supplies the frame; the
adapter still owns the naming, the descriptor and the refusal.

### Bootstrap a bare runner

eyestruct's supported offline lane is the checksummed browser bundle:

```sh
eyestruct init --browser-bundle eyestruct-browser.tgz
```

`init` hashes the tarball, unpacks it once, and records the pin, so the capture
runs offline on a runner that cannot fetch chrome on demand.

When no bundle exists, the no-root recipe is `playwright-core` plus the shared
libraries unpacked into a prefix. Measured on Ubuntu 24.04 with node 22:

```sh
npm i -D playwright-core
npx playwright-core install chromium

apt-get -o Dir::State::lists=/tmp/apt-lists \
        -o Dir::Cache::archives=/tmp/apt-cache \
        depends --recurse --no-install-recommends --no-install-suggests \
        --print-uris libnss3 libnspr4 libatk1.0-0 libatk-bridge2.0-0 \
        libcups2 libdrm2 libxkbcommon0 libxcomposite1 libxdamage1 \
        libxfixes3 libxrandr2 libgbm1 libpango-1.0-0 libcairo2 libasound2 \
  | sed -n "s/^'\(http[^']*\)'.*/\1/p" | xargs -n1 curl -sSLO
mkdir -p /tmp/eye-prefix
for d in *.deb; do dpkg -x "$d" /tmp/eye-prefix; done
export LD_LIBRARY_PATH=/tmp/eye-prefix/usr/lib/x86_64-linux-gnu:$LD_LIBRARY_PATH
```

The first run without the prefix fails with `exitCode=127` and a list of
`error while loading shared libraries` lines - that list is the package list
above, not a mystery. After the prefix is on `LD_LIBRARY_PATH`, chrome
launches.

## Honest refusals, not silent greens

- No adapter bound: `see()` answers `{ ok:false, reason:'this surface has no
  eyes' }`, and the catalog lists no `see` tool (N22).
- Adapter bound, eyestruct absent: `{ ok:false, reason:'eyestruct is not on
  PATH (npm i -D eyestruct), or inject a spot' }`.
- A blank frame: eyestruct's `eyestruct[CAPTURE_TOO_SKELETAL]` crosses
  verbatim, never as a fake image (N22). Session mode keeps the same 1 KiB
  floor, so a failed page capture leaves no artifact and no green.

A pipeline should treat `2` (unreachable) differently from `1` (audited and
failing). The runner does; keep that distinction in your job steps.
