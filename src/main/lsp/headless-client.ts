// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The messages of a language server client with no editor (headless.ts): its questions, what it says it can do, and what the
// manager tells it of the server.

import type { LspSessionInfo } from './session';
import type { LspUnavailable } from './manager-context';
import { isRecord } from '../../common/unknown-values';
import { pathOfUri } from './device-places';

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

export interface Client {
  sessionId: string;
  timeout: number;
  pending: Map<number, Waiting>;
  capabilities: Promise<Record<string, unknown>> | null;
  /** One question at a time: two would open the same file twice. */
  queue: Promise<unknown>;
  indexing: (() => void)[] | null;
}

/** A file a device keeps open: its text there, and the server process that has it. */
export interface LiveFile {
  path: string;
  text: string;
  version: number;
  client: Client | null;
  /** The text the server was told last. */
  told: string;
}

export interface Context {
  manager: () => HeadlessManager;
  /** Whom the manager knows this client by. */
  ownerId: number;
  clients: Map<string, Client>;
  live: Map<string, LiveFile>;
  nextId: number;
  onProblems: (filePath: string, diagnostics: unknown) => void;
}

const CLIENT_CAPABILITIES = {
  textDocument: {
    synchronization: {},
    hover: { contentFormat: ['plaintext', 'markdown'] },
    definition: { linkSupport: true },
    references: {},
    rename: {},
    implementation: { linkSupport: true },
    typeDefinition: { linkSupport: true },
    completion: { contextSupport: true, completionItem: { snippetSupport: true } },
    signatureHelp: { signatureInformation: { documentationFormat: ['plaintext', 'markdown'], parameterInformation: { labelOffsetSupport: true } } },
    formatting: {},
    rangeFormatting: {},
    publishDiagnostics: {},
  },
  workspace: { workspaceEdit: { documentChanges: true } },
};

export function write(ctx: Context, client: Client, message: Record<string, unknown>): void {
  ctx.manager().fromClient(ctx.ownerId, client.sessionId, JSON.stringify({ jsonrpc: '2.0', ...message }));
}

export function request(ctx: Context, client: Client, method: string, params: Record<string, unknown>): Promise<unknown> {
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
export function indexed(client: Client): Promise<void> {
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

/** What the server says it can do; a start that failed is tried again at the next question. */
export async function capabilitiesOf(ctx: Context, client: Client): Promise<Record<string, unknown>> {
  client.capabilities ??= initialize(ctx, client);
  return client.capabilities.catch((error: unknown) => {
    client.capabilities = null;
    throw error;
  });
}

export function clientFor(ctx: Context, info: LspSessionInfo): Client {
  let client = ctx.clients.get(info.sessionId);
  if (!client) {
    client = { sessionId: info.sessionId, timeout: info.timeout, pending: new Map(), capabilities: null, queue: Promise.resolve(), indexing: info.state === 'indexing' ? [] : null };
    ctx.clients.set(info.sessionId, client);
  }
  return client;
}

/** The session is gone, or runs a new process that knows nothing of this client. */
function drop(ctx: Context, client: Client): void {
  ctx.clients.delete(client.sessionId);
  for (const file of ctx.live.values()) if (file.client === client) file.client = null;
  for (const waiting of client.pending.values()) waiting.reject(new Error('The language server stopped'));
  client.pending.clear();
}

export function stateOf(ctx: Context, client: Client, state: unknown): void {
  if (state === 'restarted' || state === 'stopped' || state === 'error') drop(ctx, client);
  else if (state === 'indexing') client.indexing ??= [];
  else {
    for (const done of client.indexing ?? []) done();
    client.indexing = null;
  }
}

/** What the server found in a file that is open here. */
function heardProblems(ctx: Context, params: unknown): void {
  const { uri, diagnostics } = isRecord(params) ? params : {};
  const file = ctx.live.get(pathOfUri(uri));
  if (file) ctx.onProblems(file.path, diagnostics);
}

/** An answer to a question of this client; a request of the server the manager did not answer gets a refusal. */
export function answerOf(ctx: Context, client: Client, text: unknown): void {
  const message: unknown = JSON.parse(String(text));
  if (!isRecord(message)) return;
  if (typeof message.method === 'string') {
    if (message.method === 'textDocument/publishDiagnostics') heardProblems(ctx, message.params);
    else if (message.id !== undefined) write(ctx, client, { id: message.id, error: { code: -32601, message: 'Not supported' } });
    return;
  }
  const waiting = client.pending.get(Number(message.id));
  if (!waiting) return;
  client.pending.delete(Number(message.id));
  if (isRecord(message.error)) waiting.reject(new Error(String(message.error.message)));
  else waiting.resolve(message.result);
}
