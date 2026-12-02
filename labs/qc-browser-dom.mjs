/**
 * QC harness — our DOM adapter against Chromium's own computed accessibility tree
 *
 * NOT part of `npm test`: it needs a real browser / the official MCP SDK,
 * which the package must not depend on. Install them in a scratch dir and
 * point the harness at it:
 *
 *   mkdir -p /workspace/qc && cd /workspace/qc && npm init -y
 *   npm i playwright @modelcontextprotocol/sdk && npx playwright install chromium
 *   GAMESTRUCT_QC_DEPS=/workspace/qc/node_modules node labs/qc-browser-dom.mjs
 */

import { createRequire } from 'node:module';
const DEPS = process.env.GAMESTRUCT_QC_DEPS;
if (!DEPS) {
    console.error('set GAMESTRUCT_QC_DEPS to a node_modules dir holding the harness deps');
    process.exit(2);
}
const req = createRequire(DEPS + '/');
const ROOT = new URL('..', import.meta.url).pathname;

const { chromium } = req('playwright');

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const MIME = { '.mjs': 'text/javascript', '.js': 'text/javascript', '.html': 'text/html', '.json': 'application/json' };

const PAGE = `<!doctype html>
<html><body>
<main id="app" aria-label="Sign up">
  <h1>Create account</h1>
  <form aria-label="Sign up form">
    <label for="email">Email address</label>
    <input id="email" type="email" placeholder="you@example.com">

    <label>Full name <input id="name" type="text"></label>

    <label><input id="terms" type="checkbox"> I accept the terms</label>

    <select id="plan" aria-label="Plan">
      <option value="free">Free</option>
      <option value="pro">Pro</option>
    </select>

    <div role="group" aria-labelledby="hdr">
      <span id="hdr">Billing</span>
      <input id="card" type="text" aria-label="Card number">
    </div>

    <button id="go" type="submit">Create account</button>
    <button id="typo" role="foobar">Typo role button</button>
    <button id="nameless"></button>

    <input type="hidden" id="csrf" value="token">

    <input id="vol" type="range" aria-valuenow="abc" aria-label="Volume">

    <div aria-hidden="true"><button id="ghost">Ghost</button></div>

    <a href="/help" id="help">Need help?</a>
    <img id="logo" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" alt="Creadev logo">

    <table><caption>Prices</caption><tr><th>Plan</th><th>Cost</th></tr><tr><td>Free</td><td>0</td></tr></table>

    <div role="status" id="toast">Saved</div>
  </form>
</main>
<script type="module">
  import { fromElement } from '/lib/adapters/dom.mjs';
  import { render } from '/lib/profiles/human.mjs';
  import { audit } from '/lib/profiles/human.mjs';
  const bridge = fromElement(document.getElementById('app'));
  window.__qc = {
    nodes: bridge.tree.list().map((n) => ({ id: n.id, role: n.role, name: n.name, actions: n.actions, value: n.value, level: n.level, disabled: n.disabled })),
    focus: render(bridge).focusOrder,
    problems: audit(bridge).problems,
  };
</script>
</body></html>`;

const server = http.createServer((req, res) => {
    const url = req.url.split('?')[0];
    if (url === '/') {
        res.writeHead(200, { 'content-type': 'text/html' });
        return res.end(PAGE);
    }
    const file = path.join(ROOT, url);
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        res.writeHead(404); return res.end('no');
    }
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = 'http://127.0.0.1:' + server.address().port;

const browser = await chromium.launch();
const page = await browser.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
await page.goto(base + '/', { waitUntil: 'networkidle' });
await page.waitForFunction(() => window.__qc);
const qc = await page.evaluate(() => window.__qc);

// Chromium's OWN accessibility tree, via CDP.
const cdp = await page.context().newCDPSession(page);
await cdp.send('Accessibility.enable');
const { nodes: axNodes } = await cdp.send('Accessibility.getFullAXTree');
const ax = axNodes
    .filter((n) => !n.ignored)
    .map((n) => ({ role: n.role && n.role.value, name: (n.name && n.name.value) || '' }))
    .filter((n) => n.role && n.role !== 'generic' && n.role !== 'none' && n.role !== 'RootWebArea' && n.role !== 'StaticText' && n.role !== 'InlineTextBox');

console.log('--- page errors:', errors.length ? errors : 'none');
console.log('--- our tree:');
for (const n of qc.nodes) console.log('  ', n.id.padEnd(10), (n.role || '').padEnd(12), JSON.stringify(n.name), n.actions.length ? n.actions : '');
console.log('--- chromium a11y (interactive):');
for (const n of ax.filter((x) => ['button', 'textbox', 'checkbox', 'combobox', 'slider', 'link', 'img', 'heading', 'table', 'status', 'group', 'main', 'form'].includes(x.role))) {
    console.log('  ', (n.role || '').padEnd(12), JSON.stringify(n.name));
}
console.log('--- our audit problems:', qc.problems);

// The claim under test: for every control Chromium exposes, our tree carries a
// name at least as good (non-empty when Chromium's is non-empty), and the
// roles agree.
const byName = new Map();
for (const n of qc.nodes) byName.set(n.name, n);
const ROLE_ALIAS = { textbox: 'textbox', button: 'button', checkbox: 'checkbox', combobox: 'combobox', slider: 'slider', link: 'link', img: 'image' };
const mismatches = [];
for (const a of ax) {
    const want = ROLE_ALIAS[a.role];
    if (!want) continue;
    if (!a.name) continue; // Chromium itself could not name it; our audit covers that
    const ours = qc.nodes.find((n) => n.name === a.name && n.role === want);
    if (!ours) { mismatches.push(`missing ${want} "${a.name}" from our tree`); }
}
for (const n of qc.nodes.filter((x) => x.role === 'heading')) {
    if (!n.level) mismatches.push(`heading "${n.name}" has no level`);
}
console.log('--- mismatches:', mismatches.length ? mismatches : 'none');

await browser.close();
server.close();
