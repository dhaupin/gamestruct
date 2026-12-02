/**
 * QC harness — the eyes with REAL png bytes (a Chromium screenshot)
 *
 * NOT part of `npm test`: needs playwright. See qc-browser-dom.mjs for setup.
 *
 *   GAMESTRUCT_QC_DEPS=/workspace/qc/node_modules node labs/qc-see-real.mjs
 */

import { createRequire } from 'node:module';
const DEPS = process.env.GAMESTRUCT_QC_DEPS;
if (!DEPS) {
    console.error('set GAMESTRUCT_QC_DEPS to a node_modules dir holding playwright');
    process.exit(2);
}
const req = createRequire(DEPS + '/');
const { chromium } = req('playwright');
const ROOT = new URL('..', import.meta.url).pathname;
const { Bridge } = await import(ROOT + 'lib/bridge.mjs');
const { ROLES } = await import(ROOT + 'lib/roles.mjs');


const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 320, height: 200 } });
await page.setContent('<body style="margin:0;background:#123"><h1 style="color:#fff">Frame</h1></body>');
const png = await page.screenshot();
await browser.close();

const b64 = png.toString('base64');
const dataUrl = 'data:image/png;base64,' + b64;
const bridge = new Bridge({
    name: 'eyed',
    see: async () => ({ ok: true, url: dataUrl, width: 320, height: 200, bytes: png.length }),
});
bridge.tree.add(null, { id: 'ui:a', role: ROLES.BUTTON, name: 'A' });

const res = await bridge.see({ label: 'one' });
const back = Buffer.from(String(res.url).split(',')[1], 'base64');
const ring = bridge.events(-1);
const ringJson = JSON.stringify(ring);
console.log('png bytes      :', png.length, 'magic ok:', png.slice(0, 8).toString('hex') === '89504e470d0a1a0a');
console.log('see ok         :', res.ok, 'mime:', res.mime, 'url len:', res.url.length);
console.log('round-trip     :', back.equals(png), 'decoded bytes:', back.length);
console.log('ring events    :', ring.events.length);
console.log('ring JSON size :', ringJson.length, 'bytes  (carries the payload:', ringJson.includes(b64.slice(0, 40)) + ')');

// 256 captures: how much does the ring retain?
for (let i = 0; i < 256; i += 1) await bridge.see({ label: 'x' + i });
const big = JSON.stringify(bridge.events(-1));
console.log('after 257 sees : ring JSON size', (big.length / 1024 / 1024).toFixed(1), 'MiB');
