/**
 * gamestruct — the embedded bundle builder (SPEC N27, the tool).
 *
 * A page that loads its scripts as CLASSIC `<script>` tags cannot `import` an
 * ESM package, so the client half of the embedded binding (`createFacade`)
 * has to reach it as a single IIFE. Until now every adopter wrote that
 * derivation and its drift guard by hand. This module is the derivation, once,
 * with no dependencies and no bundler.
 *
 *   const text = bundleEmbedded()            // the whole IIFE
 *   // gamestruct bundle-embedded --out web/shared/gamestruct-embedded.js
 *
 * The transform is deliberately narrow: named imports from RELATIVE modules,
 * named exports, and one export list. Anything else (a default export, an
 * `export *`, a bare side-effect import, a non-relative specifier) is a
 * REFUSAL with the file named -- a bundle that silently dropped a binding
 * would be a page that silently lost a primitive.
 *
 * The output is deterministic (no timestamps, no absolute paths), so a host's
 * drift guard is a byte compare.
 *
 * Zero dependencies.
 */

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { VERSION } from './version.mjs';

const LIB_DIR = path.dirname(fileURLToPath(import.meta.url));

/** The default entry: the client half of the boundary law. */
export const DEFAULT_ENTRY = path.join(LIB_DIR, 'bindings', 'embedded.mjs');

/** The default global the IIFE assigns. */
export const DEFAULT_GLOBAL = 'GamestructEmbedded';

const IMPORT_RE = /^import\s*\{([^}]*)\}\s*from\s*['"]([^'"]+)['"];?[ \t]*$/gm;
const EXPORT_DECL_RE = /^export\s+(async\s+function|function|class|const|let|var)\s+([A-Za-z0-9_$]+)/gm;
const EXPORT_LIST_RE = /^export\s*\{([^}]*)\}\s*;?[ \t]*$/gm;
// `\b` (not `\s`) so `import.meta.url` is caught too: it is module-only syntax
// and a classic script would throw a SyntaxError the moment it loaded.
const LEFTOVER_RE = /^\s*(import|export)\b/m;

/**
 * Bundle the embedded binding into one classic-script IIFE.
 *
 * @param {object} [opts]
 * @param {string} [opts.entry]       the entry module (defaults to the binding)
 * @param {string} [opts.globalName]  the global to assign (default GamestructEmbedded)
 * @param {string} [opts.version]     the version stamped in the banner
 * @returns {string} the bundle text
 */
export function bundleEmbedded(opts = {}) {
    const entry = path.resolve(opts.entry || DEFAULT_ENTRY);
    const globalName = opts.globalName || DEFAULT_GLOBAL;
    const version = opts.version || VERSION;

    const order = [];
    const done = new Set();
    const visiting = new Set();
    const modules = new Map();

    const visit = (file) => {
        if (done.has(file)) return;
        if (visiting.has(file)) {
            throw new Error('bundle: import cycle at ' + _rel(file));
        }
        visiting.add(file);
        let src;
        try {
            src = readFileSync(file, 'utf8');
        } catch (e) {
            throw new Error('bundle: cannot read ' + _rel(file) + ': ' + _msg(e));
        }
        const imports = [...src.matchAll(IMPORT_RE)].map((m) => m[2]);
        for (const spec of imports) {
            if (!spec.startsWith('.')) {
                throw new Error('bundle: only relative imports are supported (found "' + spec + '" in ' + _rel(file) + ')');
            }
            visit(path.resolve(path.dirname(file), spec));
        }
        modules.set(file, transform(src, file));
        visiting.delete(file);
        done.add(file);
        order.push(file);
    };

    visit(entry);

    const chunks = [];
    chunks.push('(function (root) {');
    chunks.push("    'use strict';");
    chunks.push('    var __mods = {};');
    for (const file of order) {
        const mod = modules.get(file);
        chunks.push('    __mods[' + JSON.stringify(_rel(file)) + '] = (function () {');
        chunks.push(mod.code.replace(/\s+$/, ''));
        chunks.push('        return { ' + mod.exports.map((e) => (e.local === e.exported ? e.local : e.exported + ': ' + e.local)).join(', ') + ' };');
        chunks.push('    })();');
    }
    chunks.push(
        '    root[' + JSON.stringify(globalName) + '] = Object.assign({ version: ' + JSON.stringify(version) + ' }, __mods[' + JSON.stringify(_rel(entry)) + ']);',
    );
    chunks.push("})(typeof globalThis !== 'undefined' ? globalThis : this);");
    chunks.push('');

    const banner = [
        '// gamestruct embedded binding (SPEC N27) - GENERATED, DO NOT EDIT.',
        '// Source: gamestruct@' + version + ' lib/bindings/embedded.mjs',
        '// Regenerate: gamestruct bundle-embedded --out <path>',
        '',
        '',
    ].join('\n');
    return banner + chunks.join('\n');
}

/** Transform one ESM module into a function body + its export names. */
function transform(src, file) {
    const exports = [];
    let out = src;

    out = out.replace(IMPORT_RE, (m, names, spec) => {
        const binds = names
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
            .map((s) => {
                const parts = s.split(/\s+as\s+/);
                return parts.length === 2 ? parts[1].trim() + ': ' + parts[0].trim() : s;
            });
        return 'const { ' + binds.join(', ') + ' } = __mods[' + JSON.stringify(_rel(path.resolve(path.dirname(file), spec))) + '];';
    });

    out = out.replace(EXPORT_DECL_RE, (m, kind, name) => {
        exports.push({ local: name, exported: name });
        return kind + ' ' + name;
    });

    out = out.replace(EXPORT_LIST_RE, (m, names) => {
        for (const s of names.split(',')) {
            const part = s.trim();
            if (!part) continue;
            const pieces = part.split(/\s+as\s+/);
            exports.push(pieces.length === 2
                ? { local: pieces[0].trim(), exported: pieces[1].trim() }
                : { local: part, exported: part });
        }
        return '';
    });

    if (LEFTOVER_RE.test(out)) {
        throw new Error('bundle: unsupported module syntax in ' + _rel(file) + ' (only named imports and named exports are supported)');
    }
    // `import.meta` and a dynamic `import()` are module-loader features a
    // classic script cannot carry: the bundle would throw a SyntaxError the
    // moment it loaded, so refuse it here instead of shipping it.
    if (/\bimport\s*(?:\.\s*meta\b|\()/.test(out)) {
        throw new Error('bundle: ' + _rel(file) + ' uses import.meta or a dynamic import (a classic script cannot carry it)');
    }
    return { code: out, exports };
}

/** A module path relative to lib/, posix-separated (the stable module key). */
function _rel(file) {
    return path.relative(LIB_DIR, file).split(path.sep).join('/');
}

function _msg(e) {
    return e && e.message ? e.message : String(e);
}
