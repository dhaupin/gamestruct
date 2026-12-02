/**
 * gamestruct — syntax-check every module the package ships.
 *
 * The gate used to be a hardcoded `node --check a && node --check b ...` list,
 * which silently skipped any file nobody remembered to add (the v1.5/v1.6
 * modules were added by hand). A file list is a consistency bug waiting to
 * happen; this walks the tree instead.
 *
 * Zero dependencies.
 */

import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ROOTS = ['bin', 'lib', 'scripts', 'packs', 'tests', 'labs'];
const SKIP = new Set(['node_modules', '.git', 'web']);

const files = [];
const walk = (dir) => {
    let entries;
    try {
        entries = readdirSync(dir, { withFileTypes: true });
    } catch {
        return;
    }
    for (const entry of entries) {
        if (SKIP.has(entry.name)) continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.(mjs|cjs|js)$/.test(entry.name)) files.push(full);
    }
};
for (const root of ROOTS) walk(path.join(ROOT, root));
files.sort();

for (const file of files) {
    try {
        execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
    } catch (err) {
        const detail = err && err.stderr ? err.stderr.toString().trim() : String(err);
        console.error('syntax: FAIL ' + path.relative(ROOT, file) + '\n' + detail);
        process.exit(1);
    }
}

console.log('syntax: ' + files.length + ' file(s) ok');
