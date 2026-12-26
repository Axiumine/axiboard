// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A scripted fake of the OpenAI Responses API, to drive the real codex CLI offline and spend nothing. The model it stands for
// follows a script: one step for each request, in order (the last step repeats). A step is a message ({ text }), a call of
// Codex's shell tool ({ call: { name: 'exec_command', arguments: { cmd } } }), a reasoning in front of either ({ reasoning }),
// or an error of the API ({ http: { status, body } }). Every request is kept (`requests`), so a test can look at what Codex sent:
// the schema of the answer, the history of a thread that was resumed.
//
// The real codex finds it with `-c model_provider="mock" -c model_providers.mock={...}` (mockProviderArgs) and a model name its
// catalog does not know (`mock-model`), which is what gives the model the `exec_command` tool. The token counts are the
// script's, not the model's. Used by test/factory-codex-real.test.js (AXIBOARD_TEST_CODEX=1, macOS only).
import { readFileSync } from 'node:fs';
import http from 'node:http';

const MODEL = 'mock-model';

/**
 * One step of the script (see above).
 * @typedef {object} Step
 * @property {string} [text] A message.
 * @property {{ name: string, arguments: string | Record<string, unknown> }} [call] A call of a tool.
 * @property {string} [reasoning] A reasoning in front of either.
 * @property {{ status: number, headers?: Record<string, string>, body: unknown }} [http] An error of the API.
 */
/**
 * A request the server got for a response.
 * @typedef {{ url: string, body: unknown }} MockRequest
 */
/** @typedef {{ steps: Step[], n: number, requests: MockRequest[] }} State */
/** @typedef {import('node:http').ServerResponse} ServerResponse */

/**
 * One server-sent event of the Responses stream.
 * @param {ServerResponse} res
 * @param {string} event
 * @param {Record<string, unknown>} data
 */
const sse = (res, event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify({ type: event, ...data })}\n\n`);

/**
 * The output item a step stands for: a message, or a call of a function.
 * @param {Step} step
 * @param {number} n
 */
function itemOf(step, n) {
  if (step.call) {
    const args = typeof step.call.arguments === 'string' ? step.call.arguments : JSON.stringify(step.call.arguments);
    return { type: 'function_call', id: `fc_${n}`, call_id: `call_${n}`, name: step.call.name, arguments: args };
  }
  return { type: 'message', id: `msg_${n}`, role: 'assistant', content: [{ type: 'output_text', text: step.text }] };
}

/**
 * The answer of one request: an error of the API, or the stream of the step.
 * @param {ServerResponse} res
 * @param {Step} step
 * @param {number} n
 */
function answer(res, step, n) {
  const id = `resp_${n}`;
  if (step.http) {
    res.writeHead(step.http.status, { 'content-type': 'application/json', ...(step.http.headers ?? {}) });
    res.end(JSON.stringify(step.http.body));
    return;
  }
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  sse(res, 'response.created', { response: { id } });
  if (step.reasoning) {
    const reasoning = { type: 'reasoning', id: `rs_${n}`, summary: [{ type: 'summary_text', text: step.reasoning }] };
    sse(res, 'response.output_item.added', { output_index: 0, item: reasoning });
    sse(res, 'response.output_item.done', { output_index: 0, item: reasoning });
  }
  const item = itemOf(step, n);
  sse(res, 'response.output_item.added', { output_index: 0, item });
  sse(res, 'response.output_item.done', { output_index: 0, item });
  const usage = { input_tokens: 1000 + n, input_tokens_details: { cached_tokens: 100 }, output_tokens: 50, output_tokens_details: { reasoning_tokens: 10 }, total_tokens: 1050 + n };
  sse(res, 'response.completed', { response: { id, usage } });
  res.end();
}

/**
 * Reads a request to its end.
 * @param {import('node:http').IncomingMessage} req
 * @returns {Promise<string>}
 */
function bodyOf(req) {
  return new Promise((resolve) => {
    let body = '';
    req.on('data', (/** @type {Buffer} */ chunk) => { body += chunk; });
    req.on('end', () => resolve(body));
  });
}

/**
 * The handler of the server: the list of models is empty, a request for a response takes the next step of the script.
 * @param {State} state
 * @returns {import('node:http').RequestListener}
 */
function handlerOf(state) {
  return async (req, res) => {
    const body = await bodyOf(req);
    const url = String(req.url);
    if (req.method === 'GET' && url.includes('models')) {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ models: [] }));
      return;
    }
    if (!url.includes('/responses')) {
      res.writeHead(404);
      res.end('{}');
      return;
    }
    state.requests.push({ url, body: body ? JSON.parse(body) : null });
    const step = state.steps[Math.min(state.n, state.steps.length - 1)] ?? { text: '' };
    state.n += 1;
    answer(res, step, state.n);
  };
}

/**
 * Closes the server, with the connections Codex may still hold open.
 * @param {import('node:http').Server} server
 * @returns {Promise<void>}
 */
function closeOf(server) {
  return new Promise((done) => {
    server.closeAllConnections();
    server.close(() => done());
  });
}

/**
 * The port the server listens on.
 * @param {import('node:http').Server} server
 */
function portOf(server) {
  const address = server.address();
  if (typeof address !== 'object' || address === null) throw new Error('the mock server has no port');
  return address.port;
}

/**
 * Starts the server on a free port of the loopback; `steps` is the script (see above).
 * @param {Step[]} [steps]
 * @returns {Promise<{ url: string, requests: MockRequest[], close: () => Promise<void> }>}
 */
export function startMockServer(steps = []) {
  /** @type {State} */
  const state = { steps, n: 0, requests: [] };
  const server = http.createServer(handlerOf(state));
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve({
        url: `http://127.0.0.1:${portOf(server)}/v1`,
        requests: state.requests,
        close: () => closeOf(server),
      });
    });
  });
}

/**
 * The `-c` that make codex use the server as its provider.
 * @param {string} url
 */
export function mockProviderArgs(url) {
  return [
    '-c', 'model_provider="mock"',
    '-c', `model_providers.mock={name="mock",base_url="${url}",wire_api="responses",requires_openai_auth=false,supports_websockets=false}`,
  ];
}

export { MODEL };

// As a program: node testing/codex-mock-server.mjs <script.json> prints the url and serves until it is stopped.
if (import.meta.url === `file://${process.argv[1]}` && process.argv[2]) {
  void startMockServer(JSON.parse(readFileSync(process.argv[2], 'utf8'))).then((server) => console.log(server.url));
}
