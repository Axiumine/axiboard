// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// A fake Infisical for the tests of scripts/qodana-token.mjs: a real HTTP server on 127.0.0.1 that answers the two calls
// the module makes (the Universal Auth login, the list of a folder's secrets), and the fetch that sends the module's
// https://infisical.test requests to it. `state` is read at every request, so a test changes the answers as it goes:
//
//   login    { status, body, raw }  the answer of the login
//   folder   { status, body, raw }  the answer of the folder
//
// A `body` is sent as JSON, or as the text it is when `raw` is true.
//
// `requests` lists what arrived: { method, path, search, headers, body }.
const http = require('node:http');
const https = require('node:https');

const HOST = 'https://infisical.test';

/** @typedef {{ status: number, body: unknown, raw?: boolean }} Answer */
/** @typedef {{ login: Answer, folder: Answer }} State */
/** @typedef {{ method: string | undefined, path: string, search: URLSearchParams, headers: import('node:http').IncomingHttpHeaders, body: string }} Request */

function answer(/** @type {import('node:http').ServerResponse} */ response, /** @type {Answer} */ { status, body, raw }) {
  response.writeHead(status, { 'content-type': 'application/json' });
  response.end(raw ? body : JSON.stringify(body));
}

function handle(/** @type {State} */ state, /** @type {Request[]} */ requests) {
  return (/** @type {import('node:http').IncomingMessage} */ request, /** @type {import('node:http').ServerResponse} */ response) => {
    /** @type {Buffer[]} */
    const chunks = [];
    request.on('data', (/** @type {Buffer} */ chunk) => chunks.push(chunk));
    request.on('end', () => {
      const url = new URL(request.url ?? '', 'http://127.0.0.1');
      requests.push({
        method: request.method,
        path: url.pathname,
        search: url.searchParams,
        headers: request.headers,
        body: Buffer.concat(chunks).toString('utf8'),
      });
      if (url.pathname === '/api/v1/auth/universal-auth/login') return answer(response, state.login);
      if (url.pathname === '/api/v4/secrets') return answer(response, state.folder);
      return answer(response, { status: 404, body: {} });
    });
  };
}

/**
 * Starts the server, over HTTPS when `tlsOptions` (a key and a certificate) are given. Answers { requests, origin, fetch,
 * close }.
 */
async function startFakeInfisical(/** @type {State} */ state, /** @type {import('node:https').ServerOptions | undefined} */ tlsOptions = undefined) {
  /** @type {Request[]} */
  const requests = [];
  const handler = handle(state, requests);
  const server = tlsOptions ? https.createServer(tlsOptions, handler) : http.createServer(handler);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(undefined)));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('the fake server has no port');
  const origin = `${tlsOptions ? 'https' : 'http'}://127.0.0.1:${address.port}`;

  return {
    requests,
    origin,
    // The module only talks https: its address is rewritten to the local server.
    fetch: (/** @type {string} */ url, /** @type {RequestInit | undefined} */ init) => globalThis.fetch(url.replace(HOST, origin), init),
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

/** A folder answer with these secrets, and the imports that come before them. */
function folderOf(/** @type {[string, string][]} */ secrets, /** @type {[string, string][][]} */ imports = []) {
  const entry = (/** @type {[string, string]} */ [secretKey, secretValue]) => ({ secretKey, secretValue });
  return { status: 200, body: { secrets: secrets.map(entry), imports: imports.map((list) => ({ secrets: list.map(entry) })) } };
}

module.exports = { HOST, startFakeInfisical, folderOf };
