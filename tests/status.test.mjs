/**
 * gamestruct — the family-status@1 reader clause (docs/status.md, eyestruct#25).
 *
 * CSP connect-src governs fetch() BEFORE any CORS header is consulted, so
 * every origin the family-status island fetches must be in the page's own
 * connect-src. A sibling missing here is a dark row at the reader with a
 * correct 200 and ACAO behind it — the exact shape that kept the grid reading
 * "Failed to fetch". This leg fails at the cause: the island's table and the
 * served CSP can never drift apart silently again.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

test('status: the page CSP connect-src covers every sibling origin the island fetches', () => {
  const island = readFileSync(join(REPO_ROOT, 'web', 'src', 'components', 'FamilyStatusIsland.jsx'), 'utf8');
  const siblings = [...island.matchAll(/origin:\s*'([^']+)'/g)].map((m) => m[1]);
  assert.ok(siblings.length >= 4, `island declares its siblings (found ${siblings.length})`);

  const headers = readFileSync(join(REPO_ROOT, 'web', 'public', '_headers'), 'utf8');
  const csp = headers.split('\n').find((l) => l.includes('Content-Security-Policy:'));
  assert.ok(csp, 'the served _headers carries a CSP');
  const connectSrc = csp.slice(csp.indexOf('connect-src'), csp.indexOf(';', csp.indexOf('connect-src')));

  const self = 'https://gamestruct.creadev.org';
  for (const origin of siblings) {
    if (origin === self) continue;
    assert.ok(
      connectSrc.includes(origin),
      `connect-src must carry ${origin} (the island fetches it); add it in web/public/_headers`,
    );
  }
});

test('status: every live self-check is registered in labs/battery.json', async () => {
    // The status emitter reconciles the LIVE battery against the committed
    // contract and reads RED for an unlisted check (a silently-shrunk green is
    // refused). That reconcile ran only in the Cloudflare build, so a check
    // added without its contract line was green locally and red in CI. This is
    // the same rule, one step earlier.
    const { runSelfChecks } = await import('../lib/selfcheck.mjs');
    const contract = JSON.parse(readFileSync(join(REPO_ROOT, 'labs', 'battery.json'), 'utf8'));
    const live = (await runSelfChecks()).rows.map((c) => c.name);
    const listed = new Set(contract.checks);
    assert.deepEqual(live.filter((n) => !listed.has(n)), [],
        'a live check is unaccounted for in labs/battery.json');
    assert.deepEqual(contract.checks.filter((n) => !live.includes(n)), [],
        'labs/battery.json names a check the battery no longer runs');
    assert.equal(new Set(contract.checks).size, contract.checks.length, 'the contract lists a name twice');
});
