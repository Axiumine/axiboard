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

function answer(response, { status, body, raw }) {
  response.writeHead(status, { 'content-type': 'application/json' });
  response.end(raw ? body : JSON.stringify(body));
}

function handle(state, requests) {
  return (request, response) => {
    const chunks = [];
    request.on('data', (chunk) => chunks.push(chunk));
    request.on('end', () => {
      const url = new URL(request.url, 'http://127.0.0.1');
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
async function startFakeInfisical(state, tlsOptions) {
  const requests = [];
  const handler = handle(state, requests);
  const server = tlsOptions ? https.createServer(tlsOptions, handler) : http.createServer(handler);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const origin = `${tlsOptions ? 'https' : 'http'}://127.0.0.1:${server.address().port}`;

  return {
    requests,
    origin,
    // The module only talks https: its address is rewritten to the local server.
    fetch: (url, init) => globalThis.fetch(url.replace(HOST, origin), init),
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

/** A folder answer with these secrets, and the imports that come before them. */
function folderOf(secrets, imports = []) {
  const entry = ([secretKey, secretValue]) => ({ secretKey, secretValue });
  return { status: 200, body: { secrets: secrets.map(entry), imports: imports.map((list) => ({ secrets: list.map(entry) })) } };
}

module.exports = { HOST, startFakeInfisical, folderOf };
