// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What factory-graph-server.test.js and factory-graph-server-limits.test.js share.

const srcPaths = require('../../testing/paths');
const { afterEach } = require('node:test');
const http = require('node:http');

const { createGraphServer } = require(srcPaths.file('factory/graph-server'));

const str = { type: 'string' };
const int = { type: 'integer' };
const CBM_TOOLS = [
  { name: 'search_graph', description: 'Find symbols.', inputSchema: { type: 'object', properties: { project: str, query: str, limit: int, max_output_tokens: int }, required: ['project'] } },
  { name: 'get_code_snippet', description: 'Source.', inputSchema: { type: 'object', properties: { project: str, qualified_name: str }, required: ['project', 'qualified_name'] } },
  { name: 'index_repository', description: 'Index.', inputSchema: { type: 'object', properties: { repo_path: str } } },
  { name: 'list_projects', description: 'Every project.', inputSchema: { type: 'object', properties: {} } },
  { name: 'delete_project', description: 'Delete.', inputSchema: { type: 'object', properties: { project: str } } },
];

/** A fake of the app's CBM session: what it was asked, and what it answers. */
function fakeCbm(over = {}) {
  const calls = [];
  const requests = [];
  return {
    calls,
    requests,
    call: async (tool, args, opts) => {
      calls.push([tool, args, opts]);
      return over.call ? over.call(tool, args) : { rows: [[`${tool} of ${args.project}`]] };
    },
    request: async (method, params, opts) => {
      requests.push([method, params, opts]);
      return over.request ? over.request() : { tools: CBM_TOOLS };
    },
  };
}

const servers = [];
afterEach(async () => {
  for (const server of servers.splice(0)) await server.stop();
});

function setup(over = {}, deps = {}) {
  const cbm = fakeCbm(over);
  const logs = [];
  const server = createGraphServer({ cbm, log: (message) => logs.push(message), ...deps });
  servers.push(server);
  return { cbm, logs, server };
}

/** One request, as a program on this computer would send it; resolves { status, json, text } or { status: 0 } when the connection is cut. */
function send(url, { token, body, method = 'POST', headers = {}, path } = {}) {
  const target = new URL(url);
  let payload = typeof body === 'string' ? body : JSON.stringify(body);
  if (body === undefined) payload = '';
  return new Promise((resolve) => {
    const req = http.request(
      {
        host: target.hostname,
        port: target.port,
        path: path ?? target.pathname,
        method,
        agent: false,
        headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
      },
      (res) => {
        let text = '';
        res.on('data', (chunk) => {
          text += chunk;
        });
        res.on('end', () => {
          let json = null;
          try {
            json = JSON.parse(text);
          } catch {
            /* not JSON */
          }
          resolve({ status: res.statusCode, text, json });
        });
      },
    );
    req.on('error', () => resolve({ status: 0, text: '', json: null }));
    req.end(payload);
  });
}

const rpc = (lease, method, params, id = 1) => send(lease.url, { token: lease.token, body: { jsonrpc: '2.0', id, method, params } });
const callTool = (lease, name, args) => rpc(lease, 'tools/call', { name, arguments: args });
const textOf = (answer) => answer.json.result.content[0].text;

module.exports = { str, CBM_TOOLS, setup, send, rpc, callTool, textOf };
