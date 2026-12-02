/**
 * gamestruct — the rule index guard (house rule 4).
 *
 * "Every rule has a test" is a house rule, and an unenforced rule is a wish.
 * This guard makes the SPEC's own index machine-checkable:
 *   - the rule numbers are contiguous from N1 (no N12b, no silent gaps);
 *   - every rule is NAMED by at least one test (so a new rule cannot land
 *     without its assertion, and the citation is greppable);
 *   - the conformance index in section 9 covers every rule (so adding a rule
 *     without updating the index is a test failure, not a review miss).
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const spec = readFileSync(join(ROOT, 'SPEC.md'), 'utf8');

const defined = [...new Set([...spec.matchAll(/^- \*\*N(\d+)\b/gm)].map((m) => Number(m[1])))].sort((a, b) => a - b);

const testText = readdirSync(join(ROOT, 'tests'))
    .filter((f) => /\.(mjs|cjs)$/.test(f))
    .map((f) => readFileSync(join(ROOT, 'tests', f), 'utf8'))
    .join('\n');

test('the rule numbers are contiguous from N1', () => {
    assert.ok(defined.length >= 37, 'the spec defines at least the 37 rules shipped in 1.6.0');
    assert.deepEqual(defined, Array.from({ length: defined.length }, (_, i) => i + 1),
        'rules must be N1..Nk with no gap and no lettered suffix (N12b breaks the index)');
});

test('every rule is named by a test (house rule 4)', () => {
    const uncited = defined.filter((n) => !new RegExp('N' + n + '(?!\\d)').test(testText));
    assert.deepEqual(uncited, [],
        'these rules have no test naming them: add the assertion (and its N-number) to a test');
});

test('the conformance index (section 9) covers every rule', () => {
    const section = spec.slice(spec.indexOf('## 9. Conformance'), spec.indexOf('## 10.'));
    const covered = new Set();
    for (const m of section.matchAll(/N(\d+)\s*[–-]\s*N(\d+)/g)) {
        for (let n = Number(m[1]); n <= Number(m[2]); n += 1) covered.add(n);
    }
    for (const m of section.matchAll(/N(\d+)(?!\s*[–-])/g)) covered.add(Number(m[1]));
    const missing = defined.filter((n) => !covered.has(n));
    assert.deepEqual(missing, [], 'the conformance index must name every rule (a rule with no index row is unfindable)');
});
