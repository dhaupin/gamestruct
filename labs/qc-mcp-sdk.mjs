/**
 * QC harness — the official MCP SDK over stdio against `gamestruct mcp`
 *
 * NOT part of `npm test`: it needs a real browser / the official MCP SDK,
 * which the package must not depend on. Install them in a scratch dir and
 * point the harness at it:
 *
 *   mkdir -p /workspace/qc && cd /workspace/qc && npm init -y
 *   npm i playwright @modelcontextprotocol/sdk && npx playwright install chromium
 *   GAMESTRUCT_QC_DEPS=/workspace/qc/node_modules node labs/qc-mcp-sdk.mjs
 */

import { createRequire } from 'node:module';
const DEPS = process.env.GAMESTRUCT_QC_DEPS;
if (!DEPS) {
    console.error('set GAMESTRUCT_QC_DEPS to a node_modules dir holding the harness deps');
    process.exit(2);
}
const req = createRequire(DEPS + '/');
const ROOT = new URL('..', import.meta.url).pathname;

const { Client } = req('@modelcontextprotocol/sdk/client/index.js');
const { StdioClientTransport } = req('@modelcontextprotocol/sdk/client/stdio.js');

const { buildBridge } = await import(ROOT + 'lib/adapters/webform.mjs');
const { createHandler } = await import(ROOT + 'lib/bindings/http.mjs');

import http from 'node:http';

const bridge = buildBridge({
    surface: 'contact',
    fields: [
        { id: 'name', label: 'Your name', type: 'text' },
        { id: 'topic', label: 'Topic', type: 'select', options: ['Sales', 'Support'] },
    ],
    submit: { label: 'Send' },
}, { send: async (verb, args) => ({ ok: true, verb, args }) });
const door = createHandler(bridge);
const server = http.createServer(async (req, res) => {
    let body = '';
    for await (const c of req) body += c;
    const r = await door({ method: req.method, url: req.url, headers: req.headers, body: body || undefined });
    res.writeHead(r.status, r.headers);
    res.end(JSON.stringify(r.body));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = 'http://127.0.0.1:' + server.address().port;

const transport = new StdioClientTransport({
    command: 'node',
    args: [ROOT + 'bin/gamestruct.mjs', 'mcp', '--door', url, '--name', 'contact'],
    stderr: 'pipe',
});
transport.stderr?.on('data', (d) => process.stderr.write('[door stderr] ' + d));
const client = new Client({ name: 'qc', version: '0.0.1' }, { capabilities: {} });

const out = {};
try {
    await client.connect(transport);
    out.initialize = { serverInfo: client.getServerVersion(), capabilities: client.getServerCapabilities() };
    const tools = await client.listTools();
    out.tools = tools.tools.map((t) => ({ name: t.name, description: (t.description || '').slice(0, 50), schema: t.inputSchema && t.inputSchema.type, required: t.inputSchema && t.inputSchema.required }));
    const button = tools.tools.find((t) => t.name.includes('submit'));
    const call = await client.callTool({ name: button.name, arguments: { verb: 'activate' } });
    out.call = { isError: !!call.isError, content: call.content };
    const bad = await client.callTool({ name: 'act__nope', arguments: {} });
    out.unknownTool = { isError: !!bad.isError, content: bad.content && bad.content[0] && bad.content[0].text };
    const setv = await client.callTool({ name: tools.tools.find((t) => t.name.includes('name')).name, arguments: { verb: 'set_value', value: 'Ada' } });
    out.setValue = { isError: !!setv.isError, text: (setv.content && setv.content[0] && setv.content[0].text || '').slice(0, 120) };
} catch (e) {
    out.threw = String(e && e.message ? e.message : e);
}
console.log(JSON.stringify(out, null, 2));
await client.close().catch(() => {});
server.close();
process.exit(0);
