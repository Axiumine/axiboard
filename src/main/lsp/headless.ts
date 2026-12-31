// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A language server client with no editor, for what a paired device asks (device-code.ts): it speaks to the
// same manager as the windows, as an owner of its own, so the servers, their limits and their idle stop are
// the windows'. A file is opened for one question, with the text the device has, and closed again.

import { pathToFileURL } from 'url';
import type { LspSessionInfo } from './session';
import type { LspUnavailable } from './manager-context';
import { isRecord } from '../../common/unknown-values';

/** The owner the manager knows this client by: no window has this id. */
export const DEVICE_OWNER = -1;

export interface HeadlessManager {
  open(args: { ownerId: number; filePath: string }): Promise<LspSessionInfo | LspUnavailable>;
  fromClient(ownerId: number, sessionId: string, text: string): void;
}

/** One question to the server about the open file, and what the server says it can do. */
export interface OpenFile {
  uri: string;
  capabilities: Record<string, unknown>;
  request(method: string, params: Record<string, unknown>): Promise<unknown>;
}

interface Waiting {
  resolve(value: unknown): void;
  reject(error: Error): void;
}

interface Client {
  sessionId: string;
  timeout: number;
  pending: Map<number, Waiting>;
  capabilities: Promise<Record<string, unknown>> | null;
  /** One question at a time: two would open the same file twice. */
  queue: Promise<unknown>;
  indexing: (() => void)[] | null;
}

interface Context {
  manager: () => HeadlessManager;
  clients: Map<string, Client>;
  nextId: number;
}

const CLIENT_CAPABILITIES = {
  textDocument: {
    synchronization: {},
    hover: { contentFormat: ['plaintext', 'markdown'] },
    definition: { linkSupport: true },
    references: {},
    rename: {},
  },
  workspace: { workspaceEdit: { documentChanges: true } },
};

function write(ctx: Context, client: Client, message: Record<string, unknown>): void {
  ctx.manager().fromClient(DEVICE_OWNER, client.sessionId, JSON.stringify({ jsonrpc: '2.0', ...message }));
}

function request(ctx: Context, client: Client, method: string, params: Record<string, unknown>): Promise<unknown> {
  const id = ctx.nextId++;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      client.pending.delete(id);
      reject(new Error('The language server took too long to answer'));
    }, client.timeout);
    client.pending.set(id, {
      resolve: (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      reject: (error) => {
        clearTimeout(timer);
        reject(error);
      },
    });
    write(ctx, client, { id, method, params });
  });
}

async function initialize(ctx: Context, client: Client): Promise<Record<string, unknown>> {
  const answer = await request(ctx, client, 'initialize', { capabilities: CLIENT_CAPABILITIES });
  write(ctx, client, { method: 'initialized', params: {} });
  return isRecord(answer) && isRecord(answer.capabilities) ? answer.capabilities : {};
}

/** Waits while the server says it is indexing, no longer than its timeout: an early answer would miss places. */
function indexed(client: Client): Promise<void> {
  const waiting = client.indexing;
  if (!waiting) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, client.timeout);
    waiting.push(() => {
      clearTimeout(timer);
      resolve();
    });
  });
}

function clientFor(ctx: Context, info: LspSessionInfo): Client {
  let client = ctx.clients.get(info.sessionId);
  if (!client) {
    client = { sessionId: info.sessionId, timeout: info.timeout, pending: new Map(), capabilities: null, queue: Promise.resolve(), indexing: info.state === 'indexing' ? [] : null };
    ctx.clients.set(info.sessionId, client);
  }
  return client;
}

async function withFile<T>(ctx: Context, client: Client, file: { path: string; languageId: string; text: string }, ask: (open: OpenFile) => Promise<T>): Promise<T> {
  client.capabilities ??= initialize(ctx, client);
  const capabilities = await client.capabilities.catch((error: unknown) => {
    client.capabilities = null;
    throw error;
  });
  const uri = pathToFileURL(file.path).href;
  write(ctx, client, { method: 'textDocument/didOpen', params: { textDocument: { uri, languageId: file.languageId, version: 1, text: file.text } } });
  try {
    await indexed(client);
    return await ask({ uri, capabilities, request: (method, params) => request(ctx, client, method, params) });
  } finally {
    write(ctx, client, { method: 'textDocument/didClose', params: { textDocument: { uri } } });
  }
}

/** The session is gone, or runs a new process that knows nothing of this client. */
function drop(ctx: Context, client: Client): void {
  ctx.clients.delete(client.sessionId);
  for (const waiting of client.pending.values()) waiting.reject(new Error('The language server stopped'));
  client.pending.clear();
}

function stateOf(ctx: Context, client: Client, state: unknown): void {
  if (state === 'restarted' || state === 'stopped' || state === 'error') drop(ctx, client);
  else if (state === 'indexing') client.indexing ??= [];
  else {
    for (const done of client.indexing ?? []) done();
    client.indexing = null;
  }
}

/** An answer to a question of this client; a request of the server the manager did not answer gets a refusal. */
function answerOf(ctx: Context, client: Client, text: unknown): void {
  const message: unknown = JSON.parse(String(text));
  if (!isRecord(message)) return;
  if (typeof message.method === 'string') {
    if (message.id !== undefined) write(ctx, client, { id: message.id, error: { code: -32601, message: 'Not supported' } });
    return;
  }
  const waiting = client.pending.get(Number(message.id));
  if (!waiting) return;
  client.pending.delete(Number(message.id));
  if (isRecord(message.error)) waiting.reject(new Error(String(message.error.message)));
  else waiting.resolve(message.result);
}

export function createHeadlessLsp(manager: () => HeadlessManager) {
  const ctx: Context = { manager, clients: new Map(), nextId: 1 };
  return {
    /** What the manager sends to the owner DEVICE_OWNER. */
    receive(channel: string, sessionId: unknown, payload: unknown): void {
      const client = ctx.clients.get(String(sessionId));
      if (!client) return;
      if (channel === 'lsp-message') answerOf(ctx, client, payload);
      else if (isRecord(payload)) stateOf(ctx, client, payload.state);
    },
    /** `ask` about `filePath` with `text` in it, or why no server can be asked. */
    async open<T>(filePath: string, text: string, ask: (open: OpenFile) => Promise<T>): Promise<{ answer: T } | { unavailable: LspUnavailable }> {
      const info = await manager().open({ ownerId: DEVICE_OWNER, filePath });
      if ('unavailable' in info) return { unavailable: info };
      const client = clientFor(ctx, info);
      const run = client.queue.then(() => withFile(ctx, client, { path: filePath, languageId: info.languageId, text }, ask));
      client.queue = run.catch(() => {});
      return { answer: await run };
    },
  };
}

export type HeadlessLsp = ReturnType<typeof createHeadlessLsp>;
