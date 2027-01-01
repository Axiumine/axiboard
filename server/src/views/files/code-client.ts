// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The client of a language server, over the engine's own channels (lsp-send, lsp-message, lsp-state), as the window's
// editor has one (src/renderer/editor/addons/lsp.ts): one for each session of the engine, shared by the editors of this
// window. A file is sent whole at each change, which every server takes. Nothing here waits on the screen: a question
// that gets no answer ends by itself, and a server that started again is told of the open files once more.
//
//   const client = clientFor(link, session);
//   const doc = client.open(uri, languageId, text, listener); // null while another editor has the file
//   await client.request('textDocument/hover', { textDocument: { uri }, position });
import { isList, isRecord } from '@axiboard/shared/is-record';
import type { Link } from '../../link/link';
import { pathOfUri } from './code-uri';

/** What lsp-open answers when there is a server to join. */
export interface SessionInfo {
  readonly sessionId: string;
  readonly rootUri: string;
  readonly languageId: string;
  readonly timeout?: number | undefined;
  readonly state?: string | undefined;
  readonly message?: string | undefined;
}

export interface ServerState {
  readonly state: string;
  readonly message: string;
}

export interface DocListener {
  readonly diagnostics: (items: readonly unknown[]) => void;
  readonly state: (state: ServerState) => void;
  /** A message the server wants shown. */
  readonly note: (message: string) => void;
}

export interface OpenDoc {
  readonly change: (text: string) => void;
  readonly close: () => void;
}

export interface LspClient {
  /** What the server says it can do; empty until it has answered. */
  readonly capabilities: () => Readonly<Record<string, unknown>>;
  readonly request: (method: string, params: Record<string, unknown>) => Promise<unknown>;
  readonly open: (uri: string, languageId: string, text: string, listener: DocListener) => OpenDoc | null;
  /** Calls `freed` once the editor that has the file lets it go. Answers how to stop waiting. */
  readonly whenFree: (uri: string, freed: () => void) => () => void;
}

const CLIENT_CAPABILITIES = {
  textDocument: {
    synchronization: {},
    publishDiagnostics: {},
    completion: { completionItem: { snippetSupport: true, documentationFormat: ['markdown', 'plaintext'], insertReplaceSupport: false }, completionList: { itemDefaults: ['editRange', 'insertTextFormat'] }, contextSupport: true },
    hover: { contentFormat: ['markdown', 'plaintext'] },
    signatureHelp: { contextSupport: true, signatureInformation: { documentationFormat: ['markdown', 'plaintext'], parameterInformation: { labelOffsetSupport: true }, activeParameterSupport: true } },
    formatting: {},
    rangeFormatting: {},
    definition: {},
    implementation: {},
    typeDefinition: {},
    references: {},
  },
  window: { showMessage: {} },
};

const DEFAULT_TIMEOUT = 15_000;
const STOPPED = 'The language server stopped';

interface Waiting {
  readonly resolve: (value: unknown) => void;
  readonly reject: (error: Error) => void;
  readonly timer: ReturnType<typeof setTimeout>;
}

interface Doc {
  readonly languageId: string;
  text: string;
  version: number;
  /** Whether the server running now was told of it. */
  sent: boolean;
  readonly listener: DocListener;
}

interface Core {
  readonly link: Link;
  readonly info: SessionInfo;
  capabilities: Record<string, unknown>;
  /** Whether the server running now has answered this client's initialize. */
  introduced: boolean;
  ready: Promise<boolean>;
  nextId: number;
  readonly pending: Map<number, Waiting>;
  readonly docs: Map<string, Doc>;
  readonly waiting: Map<string, Set<() => void>>;
}

function send({ link, info }: Core, message: Record<string, unknown>): void {
  // A line that is lost shows as an answer that never comes.
  link.computer('lsp-send', info.sessionId, JSON.stringify({ jsonrpc: '2.0', ...message })).catch(() => undefined);
}

function ask(core: Core, method: string, params: Record<string, unknown>): Promise<unknown> {
  const id = core.nextId++;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      core.pending.delete(id);
      send(core, { method: '$/cancelRequest', params: { id } });
      reject(new Error('The language server took too long to answer'));
    }, core.info.timeout ?? DEFAULT_TIMEOUT);
    core.pending.set(id, { resolve, reject, timer });
    send(core, { id, method, params });
  });
}

function didOpen(core: Core, uri: string, doc: Doc): void {
  doc.sent = true;
  send(core, { method: 'textDocument/didOpen', params: { textDocument: { uri, languageId: doc.languageId, version: doc.version, text: doc.text } } });
}

/** Introduces this client, then tells of the files it has. */
async function introduce(core: Core): Promise<boolean> {
  const answer = await ask(core, 'initialize', { processId: null, rootUri: core.info.rootUri, capabilities: CLIENT_CAPABILITIES });
  const capabilities = isRecord(answer) ? answer['capabilities'] : undefined;
  core.capabilities = isRecord(capabilities) ? capabilities : {};
  send(core, { method: 'initialized', params: {} });
  core.introduced = true;
  for (const [uri, doc] of core.docs) didOpen(core, uri, doc);
  return true;
}

function start(core: Core): void {
  core.capabilities = {};
  core.introduced = false;
  core.ready = introduce(core).catch(() => false);
}

function dropAll(core: Core): void {
  for (const waiting of core.pending.values()) {
    clearTimeout(waiting.timer);
    waiting.reject(new Error(STOPPED));
  }
  core.pending.clear();
}

/** The editor of the file a URI names, however the server wrote it. */
function docOf(core: Core, uri: unknown): Doc | undefined {
  const path = pathOfUri(uri);
  return [...core.docs].find(([own]) => pathOfUri(own) === path)?.[1];
}

function notified(core: Core, method: string, params: Record<string, unknown>): void {
  const { uri, diagnostics, type, message } = params;
  if (method === 'textDocument/publishDiagnostics') docOf(core, uri)?.listener.diagnostics(isList(diagnostics) ? diagnostics : []);
  // 1 is an error and 2 a warning; what is said for the log stays there.
  else if (method === 'window/showMessage' && (type === 1 || type === 2) && typeof message === 'string') for (const doc of core.docs.values()) doc.listener.note(message);
}

function answered(core: Core, message: Record<string, unknown>): void {
  const { id, error, result } = message;
  const waiting = core.pending.get(Number(id));
  if (!waiting) return;
  core.pending.delete(Number(id));
  clearTimeout(waiting.timer);
  if (isRecord(error)) waiting.reject(new Error(String(error['message'])));
  else waiting.resolve(result);
}

function parsed(text: unknown): unknown {
  try {
    return JSON.parse(String(text));
  } catch {
    return null;
  }
}

function receive(core: Core, text: unknown): void {
  const message = parsed(text);
  if (!isRecord(message)) return;
  const { id, method, params } = message;
  if (typeof method !== 'string') answered(core, message);
  // A request the engine did not answer itself gets a refusal, so the server does not wait.
  else if (id !== undefined) send(core, { id, error: { code: -32601, message: 'Not supported' } });
  else notified(core, method, isRecord(params) ? params : {});
}

function changedState(core: Core, clients: Map<string, Core>, payload: unknown): void {
  const { state, message } = isRecord(payload) ? payload : {};
  const now: ServerState = { state: String(state), message: typeof message === 'string' ? message : '' };
  if (now.state === 'restarted' || now.state === 'stopped') {
    dropAll(core);
    for (const doc of core.docs.values()) doc.sent = false;
  }
  if (now.state === 'restarted') start(core);
  if (now.state === 'stopped') clients.delete(core.info.sessionId);
  for (const doc of core.docs.values()) doc.listener.state(now);
}

function closeDoc(core: Core, uri: string): void {
  if (core.docs.get(uri)?.sent) send(core, { method: 'textDocument/didClose', params: { textDocument: { uri } } });
  core.docs.delete(uri);
  const [next] = core.waiting.get(uri) ?? [];
  next?.();
}

function changeDoc(core: Core, uri: string, doc: Doc, text: string): void {
  if (doc.text === text) return;
  doc.text = text;
  doc.version += 1;
  if (doc.sent) send(core, { method: 'textDocument/didChange', params: { textDocument: { uri, version: doc.version }, contentChanges: [{ text }] } });
}

function openDoc(core: Core, uri: string, doc: Doc): OpenDoc | null {
  if (core.docs.has(uri)) return null;
  core.docs.set(uri, doc);
  // Before the server has answered, introduce() sends it.
  if (core.introduced) didOpen(core, uri, doc);
  return { change: (text) => changeDoc(core, uri, doc, text), close: () => closeDoc(core, uri) };
}

function whenFree(core: Core, uri: string, freed: () => void): () => void {
  const all = core.waiting.get(uri) ?? new Set();
  core.waiting.set(uri, all);
  all.add(freed);
  return () => {
    all.delete(freed);
  };
}

function clientOf(core: Core): LspClient {
  return {
    capabilities: () => core.capabilities,
    request: async (method, params) => {
      if (!(await core.ready)) throw new Error('The language server did not start');
      return ask(core, method, params);
    },
    open: (uri, languageId, text, listener) => openDoc(core, uri, { languageId, text, version: 0, sent: false, listener }),
    whenFree: (uri, freed) => whenFree(core, uri, freed),
  };
}

const REGISTRIES = new WeakMap<Link, Map<string, Core>>();

/** The sessions of one link, heard once for all of them. */
function registryOf(link: Link): Map<string, Core> {
  const known = REGISTRIES.get(link);
  if (known) return known;
  const clients = new Map<string, Core>();
  REGISTRIES.set(link, clients);
  link.onEvent(({ event, args }) => {
    if (event !== 'lsp-message' && event !== 'lsp-state') return;
    const core = clients.get(String(args[0]));
    if (!core) return;
    if (event === 'lsp-message') receive(core, args[1]);
    else changedState(core, clients, args[1]);
  });
  return clients;
}

export function clientFor(link: Link, info: SessionInfo): LspClient {
  const clients = registryOf(link);
  let core = clients.get(info.sessionId);
  if (!core) {
    core = { link, info, capabilities: {}, introduced: false, ready: Promise.resolve(false), nextId: 1, pending: new Map(), docs: new Map(), waiting: new Map() };
    clients.set(info.sessionId, core);
    start(core);
  }
  return clientOf(core);
}
