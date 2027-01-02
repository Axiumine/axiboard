// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A language server client with no editor, for what a paired device asks (device-code.ts, device-live.ts): it speaks to the
// same manager as the windows, as an owner of its own, so the servers, their limits and their idle stop are
// the windows'. A file is opened for one question, with the text the device has, and closed again; or kept open while the
// device shows it, and the server says what it finds in it.

import { pathToFileURL } from 'url';
import { answerOf, capabilitiesOf, clientFor, indexed, request, stateOf, write, type Client, type Context, type HeadlessManager, type LiveFile, type OpenFile } from './headless-client';
import type { LspUnavailable } from './manager-context';
import { isRecord } from '../../common/unknown-values';

export type { HeadlessManager, OpenFile } from './headless-client';

/** The first owner the manager knows such a client by, and the next ones under it: no window has these ids. */
export const DEVICE_OWNER = -1;

/** The windows of Axiboard Server's interface are owners under this one, far from the devices', which are counted down. */
export const SERVER_OWNERS = -(2 ** 32);

type Ask<T> = (open: OpenFile) => Promise<T>;
type Asked<T> = { answer: T } | { unavailable: LspUnavailable };

interface Question<T> {
  path: string;
  languageId: string;
  /** The text to ask about; null for the one of a file that is kept open. */
  text: string | null;
  ask: Ask<T>;
  /** Places are asked for once the server has read the project: an early answer would miss some. */
  waits: boolean;
}

/** The server is told the text of a file that is kept open: all of it, which every server takes. */
function tell(ctx: Context, client: Client, { file, languageId, text }: { file: LiveFile; languageId: string; text: string }): void {
  const uri = pathToFileURL(file.path).href;
  const version = ++file.version;
  if (file.client !== client) write(ctx, client, { method: 'textDocument/didOpen', params: { textDocument: { uri, languageId, version, text } } });
  else if (file.told !== text) write(ctx, client, { method: 'textDocument/didChange', params: { textDocument: { uri, version }, contentChanges: [{ text }] } });
  file.client = client;
  file.told = text;
}

/** A question about a file that is kept open. One about another text of it (the saved one) leaves it as it was. */
async function inLive<T>(ctx: Context, client: Client, file: LiveFile, { languageId, text, ask, waits }: Question<T>): Promise<T> {
  const capabilities = await capabilitiesOf(ctx, client);
  tell(ctx, client, { file, languageId, text: text ?? file.text });
  try {
    if (waits) await indexed(client);
    return await ask({ uri: pathToFileURL(file.path).href, capabilities, request: (method, params) => request(ctx, client, method, params) });
  } finally {
    // Not when it was closed, or the server stopped, meanwhile.
    if (file.client === client && ctx.live.get(file.path) === file) tell(ctx, client, { file, languageId, text: file.text });
  }
}

async function inFile<T>(ctx: Context, client: Client, question: Question<T>): Promise<T> {
  const live = ctx.live.get(question.path);
  if (live) return inLive(ctx, client, live, question);
  const { text } = question;
  if (text === null) throw new Error('The file was closed meanwhile');
  const capabilities = await capabilitiesOf(ctx, client);
  const uri = pathToFileURL(question.path).href;
  write(ctx, client, { method: 'textDocument/didOpen', params: { textDocument: { uri, languageId: question.languageId, version: 1, text } } });
  try {
    if (question.waits) await indexed(client);
    return await question.ask({ uri, capabilities, request: (method, params) => request(ctx, client, method, params) });
  } finally {
    write(ctx, client, { method: 'textDocument/didClose', params: { textDocument: { uri } } });
  }
}

/** One question at a time of each server. */
async function put<T>(ctx: Context, { path, text, ask, waits }: Omit<Question<T>, 'languageId'>): Promise<Asked<T>> {
  const info = await ctx.manager().open({ ownerId: ctx.ownerId, filePath: path });
  if ('unavailable' in info) return { unavailable: info };
  const client = clientFor(ctx, info);
  const run = client.queue.then(() => inFile(ctx, client, { path, languageId: info.languageId, text, ask, waits }));
  client.queue = run.catch(() => {});
  return { answer: await run };
}

/** The server has the text of each file that is kept open: after a change, or when it started again. */
async function show(ctx: Context, path: string): Promise<Asked<Record<string, unknown>>> {
  return put(ctx, { path, text: null, ask: (open) => Promise.resolve(open.capabilities), waits: false });
}

function leave(ctx: Context, path: string): void {
  const file = ctx.live.get(path);
  const client = file?.client;
  ctx.live.delete(path);
  if (!client) return;
  client.queue = client.queue.then(() => {
    if (file.client === client) write(ctx, client, { method: 'textDocument/didClose', params: { textDocument: { uri: pathToFileURL(path).href } } });
  });
}

export interface HeadlessOptions {
  ownerId?: number;
  /** Hears what the server found in a file that is kept open. */
  onProblems?: Context['onProblems'];
}

export function createHeadlessLsp(manager: () => HeadlessManager, { ownerId = DEVICE_OWNER, onProblems = () => {} }: HeadlessOptions = {}) {
  const ctx: Context = { manager, ownerId, clients: new Map(), live: new Map(), nextId: 1, onProblems };
  return {
    /** What the manager sends to this owner. */
    receive(channel: string, sessionId: unknown, payload: unknown): void {
      const client = ctx.clients.get(String(sessionId));
      if (!client) return;
      if (channel === 'lsp-message') {
        answerOf(ctx, client, payload);
        return;
      }
      if (!isRecord(payload)) return;
      const had = [...ctx.live.values()].filter((file) => file.client === client);
      stateOf(ctx, client, payload['state']);
      // A new process knows nothing of the files the device still shows.
      if (payload['state'] === 'restarted') for (const file of had) show(ctx, file.path).catch(() => {});
    },
    /** `ask` about `filePath` with `text` in it, or why no server can be asked. */
    open: <T>(filePath: string, text: string, ask: Ask<T>): Promise<Asked<T>> => put(ctx, { path: filePath, text, ask, waits: true }),
    /** `ask` about a file that is kept open, as the device has it, without waiting for the whole project to be read. */
    askLive: <T>(filePath: string, ask: Ask<T>): Promise<Asked<T>> => put(ctx, { path: filePath, text: null, ask, waits: false }),
    /** Keeps `filePath` open until `leave`: what its server can do, or why there is none. */
    async follow(filePath: string, text: string): Promise<Asked<Record<string, unknown>>> {
      const file: LiveFile = { path: filePath, text, version: 0, client: null, told: '' };
      ctx.live.set(filePath, file);
      const got = await show(ctx, filePath).catch((error: unknown) => {
        ctx.live.delete(filePath);
        throw error;
      });
      if ('unavailable' in got) ctx.live.delete(filePath);
      return got;
    },
    /** The text of a file that is kept open is another one now. */
    async change(filePath: string, text: string): Promise<void> {
      const file = ctx.live.get(filePath);
      if (!file) return;
      file.text = text;
      await show(ctx, filePath).catch(() => null);
    },
    leave: (filePath: string): void => {
      leave(ctx, filePath);
    },
  };
}

export type HeadlessLsp = ReturnType<typeof createHeadlessLsp>;
