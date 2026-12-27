// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// opencode-proxy.ts: how the OpenCode builder reaches OpenRouter without holding the key. Its shell can print its own
// environment and configuration, so a text that talks the model into it would get a key that spends money. Each run gets a
// server of its own on the loopback, with a random token in its address: the server takes chat requests only, puts the real key
// on them and passes the answer through as it comes, and it closes when the run ends. It sends on requests for the model of the
// run only: a command of the builder can still use it while the run lasts, and what such a request costs is not counted.

import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { listeningPort } from '../listening-port';

/** What of an answer goes back to the run. */
interface Answer {
  status: number;
  headers: { get(name: string): string | null };
  body: AsyncIterable<Uint8Array, unknown, unknown> | null;
}
type Forward = (url: string, init: { method: string; headers: Record<string, string>; body: Uint8Array<ArrayBuffer>; signal: AbortSignal }) => Promise<Answer>;

/** The address a run is given, and the end of it. */
interface KeyLease {
  url: string;
  token: string;
  revoke: () => void;
}

const UPSTREAM = 'https://openrouter.ai/api/v1';
/** The headers of a request that go on to OpenRouter; the key is put here, whatever the request came with. */
const PASSED = ['content-type', 'accept', 'user-agent', 'http-referer', 'x-title'];
const ANSWERED = ['content-type', 'retry-after'];
const MAX_BODY = 32 * 1024 * 1024;

async function bodyOf(request: IncomingMessage): Promise<Uint8Array<ArrayBuffer>> {
  const chunks: Buffer[] = [];
  let size = 0;
  const pieces: AsyncIterable<Buffer, unknown, unknown> = request;
  for await (const piece of pieces) {
    size += piece.length;
    if (size > MAX_BODY) throw new Error('The request is too big.');
    chunks.push(piece);
  }
  return new Uint8Array(Buffer.concat(chunks));
}

/** The id OpenRouter knows the model of a run by: without the provider's name and OpenCode's variant. */
const idOf = (model: string): string =>
  model
    .split('#', 1)
    .join('')
    .replace(/^openrouter\//, '');

/**
 * The body to send on, written again from what was read: a chat request for the model `id` that names no other one (`models` and
 * `route` let OpenRouter pick); null for anything else.
 */
function allowedBody(body: Uint8Array, id: string): Uint8Array<ArrayBuffer> | null {
  try {
    const asked = JSON.parse(Buffer.from(body).toString('utf8')) as Record<string, unknown> | null;
    if (asked?.model !== id || 'models' in asked || 'route' in asked) return null;
    return new Uint8Array(Buffer.from(JSON.stringify(asked)));
  } catch {
    return null;
  }
}

function headersOf(request: IncomingMessage, key: string): Record<string, string> {
  const passed = PASSED.flatMap((name) => {
    const value = request.headers[name];
    return typeof value === 'string' ? [[name, value] as const] : [];
  });
  return { ...Object.fromEntries(passed), authorization: `Bearer ${key}` };
}

/** Sends one request on and streams the answer back; the upstream request ends when the run's does. */
async function pass(request: IncomingMessage, response: ServerResponse, to: { key: string; id: string; forward: Forward }): Promise<void> {
  const body = allowedBody(await bodyOf(request), to.id);
  if (body === null) {
    response.writeHead(403).end();
    return;
  }
  const controller = new AbortController();
  response.on('close', () => controller.abort());
  const answer = await to.forward(`${UPSTREAM}/chat/completions`, {
    method: 'POST',
    headers: headersOf(request, to.key),
    body,
    signal: controller.signal,
  });
  const headers = ANSWERED.flatMap((name) => {
    const value = answer.headers.get(name);
    return value === null ? [] : [[name, value] as const];
  });
  response.writeHead(answer.status, Object.fromEntries(headers));
  if (answer.body === null) response.end();
  else await pipeline(Readable.from(answer.body), response);
}

/** A server for one run on `model`. `forward` is the app's fetch; the tests give their own. */
async function leaseKey(key: string, model: string, forward: Forward = fetch): Promise<KeyLease> {
  const token = randomBytes(24).toString('hex');
  const path = `/${token}/v1/chat/completions`;
  const server = createServer((request, response) => {
    if (request.method !== 'POST' || request.url !== path) {
      response.writeHead(404).end();
      return;
    }
    pass(request, response, { key, id: idOf(model), forward }).catch(() => {
      // Nothing of the error goes back: it could name the key.
      if (!response.headersSent) response.writeHead(502);
      response.end();
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const port = listeningPort(server);
  return {
    url: `http://127.0.0.1:${port}/${token}/v1`,
    token,
    revoke: () => {
      server.close();
      server.closeAllConnections();
    },
  };
}

export { leaseKey };
export type { Forward, KeyLease };
