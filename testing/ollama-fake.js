// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Ollama made up for the tests: a server on this computer that answers as the real one does, and keeps what it was
// asked. The models are those it is given; what a model writes is told by the test.
const http = require('node:http');

/**
 * @typedef {{ name: string, size?: number, digest?: string, capabilities?: string[], remote_host?: string, shown?: object, format?: string | null }} FakeModel
 * @typedef {{ role: string, content: string, tool_calls?: unknown[], tool_name?: string }} SentMessage
 * @typedef {{ model: string, messages: SentMessage[], tools?: { function: { name: string } }[], keep_alive?: number | string, stream?: boolean, options?: Record<string, number> }} SentBody
 * @typedef {{ path: string, body: SentBody | null }} Seen
 * @typedef {(response: import('node:http').ServerResponse, body: SentBody) => unknown} Answer
 * @typedef {{ texts?: string[], calls?: [name: string, args: object][], kept?: number, more?: object }} Told
 */

const MODEL = 'qwen3.5:4b-q4_K_M';
const ABLE = ['completion', 'vision', 'tools', 'thinking'];

/**
 * @param {import('node:http').ServerResponse} response
 * @param {...object} lines
 */
function writeLines(response, ...lines) {
  for (const line of lines) response.write(`${JSON.stringify(line)}\n`);
}

/** What the model says, as /api/chat sends it: each text a piece, then the calls, then the end. */
function said(/** @type {Told} */ { texts = [], calls = [], kept = 4384, more = {} } = {}) {
  /** @type {Answer} */
  return (response, body) => {
    writeLines(response, ...texts.map((content) => ({ model: body.model, message: { role: 'assistant', content }, done: false })));
    if (calls.length) writeLines(response, { model: body.model, message: { role: 'assistant', content: '', tool_calls: calls.map(([name, args]) => ({ function: { name, arguments: args } })) }, done: false });
    writeLines(response, { model: body.model, message: { role: 'assistant', content: '' }, done: true, done_reason: 'stop', prompt_eval_count: 4400, prompt_eval_cached_count: kept, ...more });
    response.end();
  };
}

/**
 * @param {number} status
 * @param {string} error
 */
const refused = (status, error) =>
  /** @type {Answer} */ (
    (response) => {
      response.writeHead(status).end(JSON.stringify({ error }));
    }
  );

class FakeOllama {
  /** @type {Seen[]} */
  seen = [];
  /** What each chat is answered, in order; the last one goes on. @type {Answer[]} */
  chats = [said({ texts: ['Hello.'] })];
  /** @type {string[]} */
  loaded = [];
  /** An answer in the place of the usual one, by path. @type {Record<string, Answer>} */
  instead = {};
  address = '';
  /** @type {FakeModel[]} */
  models;
  /** @type {http.Server} */
  server;

  /** @param {FakeModel[]} models */
  constructor(models) {
    this.models = models;
    this.server = http.createServer((request, response) => {
      void this.#answer(request, response);
    });
  }

  /** @param {string} path */
  asked(path) {
    return this.seen.filter((one) => one.path === path).map(({ body }) => body);
  }

  /**
   * @param {import('node:http').IncomingMessage} request
   * @param {import('node:http').ServerResponse} response
   */
  async #answer(request, response) {
    let text = '';
    for await (const piece of /** @type {AsyncIterable<unknown, unknown, unknown>} */ (request)) text += String(piece);
    const path = request.url ?? '';
    /** @type {SentBody} */
    const body = JSON.parse(text || '{"model":"","messages":[]}');
    this.seen.push({ path, body: text ? body : null });
    const own = this.instead[path];
    if (own) own(response, body);
    else this.#usual(path, body, response);
  }

  /**
   * @param {string} path
   * @param {SentBody} body
   * @param {import('node:http').ServerResponse} response
   */
  #usual(path, body, response) {
    /** @type {Record<string, () => unknown>} */
    const answers = {
      '/api/version': () => response.end(JSON.stringify({ version: '0.40.25' })),
      '/api/tags': () => response.end(JSON.stringify({ models: this.models.map(({ name, size = 4e9, digest = name, remote_host, format = 'gguf' }) => ({ name, size, digest, remote_host, ...(format !== null && { details: { format } }) })) })),
      '/api/ps': () => response.end(JSON.stringify({ models: this.loaded.map((name) => ({ name, size: 4.3e9 })) })),
      '/api/show': () => {
        const model = this.models.find(({ name }) => name === body.model);
        response.end(JSON.stringify({ capabilities: model?.capabilities ?? ABLE, ...model?.shown }));
      },
      '/api/generate': () => {
        this.loaded = this.loaded.filter((name) => name !== body.model);
        response.end(JSON.stringify({ done: true }));
      },
      '/api/chat': () => {
        this.loaded = [body.model];
        const next = this.chats.length > 1 ? this.chats.shift() : this.chats[0];
        next?.(response, body);
      },
      '/api/pull': () => {
        writeLines(response, { status: 'pulling manifest' }, { status: 'pulling a', digest: 'sha256:a', total: 300, completed: 100 }, { status: 'pulling b', digest: 'sha256:b', total: 100 }, { status: 'pulling a', digest: 'sha256:a', total: 300, completed: 300 }, { status: 'success' });
        this.models.push({ name: body.model });
        response.end();
      },
    };
    const answer = answers[path];
    if (answer) answer();
    else response.writeHead(404).end('404 page not found');
  }
}

/** Starts one that ends with the test. @param {import('node:test').TestContext} t @param {FakeModel[]} [models] */
async function startOllama(t, models = [{ name: MODEL }]) {
  const ollama = new FakeOllama(models);
  await new Promise((resolve) => {
    ollama.server.listen(0, '127.0.0.1', () => {
      resolve(null);
    });
  });
  const at = ollama.server.address();
  ollama.address = `127.0.0.1:${typeof at === 'object' && at ? at.port : 0}`;
  t.after(() => {
    ollama.server.closeAllConnections();
    ollama.server.close();
  });
  return ollama;
}

module.exports = { MODEL, FakeOllama, startOllama, said, refused, writeLines };
