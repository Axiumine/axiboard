// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The editor's language-server client, loaded the first time an editor shows
// a file whose project has a server on (editor/lsp-hook.mjs asks for it).
//
// One LSPClient (@codemirror/lsp-client) per session of the main process
// (lsp/manager.js), reached over IPC: send on lsp-send, messages back on
// lsp-message, the server's state on lsp-state. Every editor of the window
// showing a file of that folder and language joins the same client. The
// workspace is the app's: a jump into another file opens it where the editor
// is (hooks.openLocation), and two editors on the same file do not both talk
// to the server (the second waits, in lsp-hook.mjs).
//
// What an editor gets: hover, the server's errors and warnings, its
// suggestions (in an editable editor, with the language's and the file's
// words, editor/core.mjs mergedCompletions), signature help; and, through
// lsp-hook.mjs, Go to Definition, Rename Symbol and the server's formatting.
import DOMPurify from 'dompurify';
import { LSPClient, LSPPlugin, Workspace, hoverTooltips, signatureHelp, serverCompletion, serverDiagnostics, type Transport, type WorkspaceFile } from '@codemirror/lsp-client';
import { EditorView, showDialog } from '@codemirror/view';
import { Text, type ChangeSet } from '@codemirror/state';
import { indentUnit } from '@codemirror/language';
import type { LspOpenAnswer } from '../../../common/ipc/types';
import { present } from '../../../common/present';
import { isRecord } from '../../../common/unknown-values';

// ── What the main process and the server say ───────────────────────

/** What lsp-open answers when there is a session to join. */
type LspSession = Extract<LspOpenAnswer, { sessionId: string }>;

/** What lsp-state says of a session: { state, message }. */
interface LspState {
  state: string;
  message?: string;
}

interface LspPosition {
  line: number;
  character: number;
}
interface LspRange {
  start: LspPosition;
  end: LspPosition;
}
interface LspTextEdit {
  range: LspRange;
  newText: string;
}
/** Location | LocationLink, as a server writes them. */
interface LspLocation {
  uri?: string;
  range?: LspRange;
  targetUri?: string;
  targetRange?: LspRange;
  targetSelectionRange?: LspRange;
}
type LspLocationResponse = LspLocation | LspLocation[] | null | undefined;
interface LspWorkspaceEdit {
  changes?: Record<string, LspTextEdit[]>;
  documentChanges?: ({ textDocument?: { uri: string }; edits?: LspTextEdit[] } | null | undefined)[];
}
/** A place in a file (0-based line and character). */
interface LspPlace {
  file: string;
  line: number;
  character: number;
}

/** A file an editor of the window shows. */
interface AppFile extends WorkspaceFile {
  view: EditorView;
}

// ── Files and URIs ──────────────────────────────────────────────────

/** A character as a URI writes it when it may not stand for itself. */
const percentEncoded = (c: string): string => `%${c.charCodeAt(0).toString(16).toUpperCase()}`;

/**
 * A file path as a file: URI, as Node's pathToFileURL writes it (the main
 * process makes the folder's URI that way, and a server compares URIs as text):
 * what encodeURI encodes, and ? # ~ too; @ : + , ; = $ & ! ' ( ) * kept.
 */
function fileUri(filePath: string): string {
  let p = filePath.replace(/\\/g, '/');
  if (/^[A-Za-z]:\//.test(p)) p = `/${p}`;
  return `file://${encodeURI(p).replace(/[?#~]/g, percentEncoded)}`;
}

/** A file: URI as a path (C:\… on Windows). */
function uriPath(uri: string): string {
  let p = decodeURIComponent(new URL(uri).pathname);
  if (/^\/[A-Za-z]:\//.test(p)) p = p.slice(1).replace(/\//g, '\\');
  return p;
}

const sameFile = (a: string, b: string): boolean => {
  try {
    return uriPath(a) === uriPath(b);
  } catch {
    return a === b;
  }
};

// ── Transport: one IPC listener for every session ──────────────────

const handlers = new Map<string, Set<(message: string) => void>>(); // sessionId → Set of the client's handlers
let stopListening: (() => void) | null = null;

function ipcTransport(sessionId: string): Transport {
  if (!stopListening) {
    stopListening = window.api.onLspMessage((id, message) => {
      for (const handler of handlers.get(String(id)) || []) handler(String(message));
    });
  }
  const set = new Set<(message: string) => void>();
  handlers.set(sessionId, set);
  return {
    send: (message) => window.api.lspSend(sessionId, message),
    subscribe: (handler) => set.add(handler),
    unsubscribe: (handler) => set.delete(handler),
  };
}

// ── The app's workspace ─────────────────────────────────────────────

class AppWorkspace extends Workspace {
  declare files: AppFile[];
  declare versions: Map<string, number>;
  declare opener: ((path: string) => Promise<EditorView | null>) | null;

  constructor(client: LSPClient) {
    super(client);
    this.files = [];
    this.versions = new Map();
    this.opener = null; // (path) → Promise<EditorView | null>, set by the editor that jumps
  }

  nextVersion(uri: string): number {
    const version = (this.versions.get(uri) ?? -1) + 1;
    this.versions.set(uri, version);
    return version;
  }

  override getFile(uri: string): AppFile | null {
    return this.files.find((f) => f.uri === uri) || this.files.find((f) => sameFile(f.uri, uri)) || null;
  }

  syncFiles() {
    const result: { changes: ChangeSet; file: AppFile; prevDoc: Text }[] = [];
    for (const file of this.files) {
      const plugin = LSPPlugin.get(file.view);
      if (!plugin) continue;
      const changes = plugin.unsyncedChanges;
      if (!changes.empty) {
        result.push({ changes, file, prevDoc: file.doc });
        file.doc = file.view.state.doc;
        file.version = this.nextVersion(file.uri);
        plugin.clear();
      }
    }
    return result;
  }

  openFile(uri: string, languageId: string, view: EditorView) {
    if (this.getFile(uri)) return; // lsp-hook.mjs lets one editor per file in; this is a guard
    const file: AppFile = { uri, languageId, version: this.nextVersion(uri), doc: view.state.doc, view, getView: () => file.view };
    this.files.push(file);
    this.client.didOpen(file);
  }

  /** With no view, whichever editor shows the file. */
  closeFile(uri: string, view: EditorView | null) {
    const file = this.getFile(uri);
    if (!file || (view && file.view !== view)) return;
    this.files = this.files.filter((f) => f !== file);
    this.client.didClose(file.uri);
  }

  override async requestFile(uri: string): Promise<WorkspaceFile | null> {
    const open = this.getFile(uri);
    if (open) return open;
    const read: unknown = await window.api.readFileForPanel(uriPath(uri)).catch(() => null);
    if (!isRecord(read) || !read.ok || typeof read.content !== 'string') return null;
    return { uri, languageId: '', version: 0, doc: Text.of(read.content.split(/\r\n|\r|\n/)), getView: () => null };
  }

  override async displayFile(uri: string): Promise<EditorView | null> {
    const open = this.getFile(uri);
    if (open) return open.view;
    return this.opener ? this.opener(uriPath(uri)) : null;
  }
}

// ── Clients ─────────────────────────────────────────────────────────

interface ClientEntry {
  client: LSPClient;
  transport: Transport;
  session: LspSession;
  views: Set<EditorView>;
  listeners: Set<(state: LspState) => void>;
  state: LspState;
}

const clients = new Map<string, ClientEntry>(); // sessionId → { client, session, views, listeners, state }
const workspaces = new WeakMap<LSPClient, AppWorkspace>(); // each client's, as its factory made it

/** The server's capabilities read here: what each holds is only looked at as yes or no. */
type Capabilities = Partial<Record<'definitionProvider' | 'referencesProvider' | 'implementationProvider' | 'typeDefinitionProvider' | 'renameProvider' | 'documentRangeFormattingProvider' | 'documentFormattingProvider', unknown>>;
const capabilitiesOf = ({ serverCapabilities }: { serverCapabilities: Capabilities | null }): Capabilities | null => serverCapabilities;
let stopStates: (() => void) | null = null;

function listenStates() {
  if (stopStates) return;
  stopStates = window.api.onLspState((sessionId, state) => {
    const entry = clients.get(sessionId);
    if (!entry) return;
    entry.state = state;
    if (state.state === 'restarted') {
      // A new process: the client introduces itself again and reopens its files.
      entry.client.disconnect();
      entry.client.connect(entry.transport);
    } else if (state.state === 'stopped') {
      entry.client.disconnect();
      clients.delete(sessionId);
      handlers.delete(sessionId);
    }
    for (const listener of entry.listeners) listener(state);
  });
}

function clientFor(session: LspSession): ClientEntry {
  listenStates();
  let entry = clients.get(session.sessionId);
  if (entry) return entry;
  const client = new LSPClient({
    rootUri: session.rootUri,
    ...(session.timeout === undefined ? {} : { timeout: session.timeout }),
    // Hover and suggestion docs are the server's Markdown made HTML: cleaned before they are shown.
    sanitizeHTML: (html: string) => DOMPurify.sanitize(html),
    workspace: (c: LSPClient) => {
      const made = new AppWorkspace(c);
      workspaces.set(c, made);
      return made;
    },
    extensions: [serverDiagnostics()],
  });
  const transport = ipcTransport(session.sessionId);
  client.connect(transport);
  entry = { client, transport, session, views: new Set(), listeners: new Set(), state: { state: session.state || 'starting', message: session.message || '' } };
  clients.set(session.sessionId, entry);
  return entry;
}

// ── Locations ───────────────────────────────────────────────────────

/** An answer of one place, of several or of none, as a list. */
function locationList(response: LspLocationResponse): LspLocation[] {
  if (Array.isArray(response)) return response;
  return response ? [response] : [];
}

/** Location | Location[] | LocationLink[] as [{ file, line, character }] (0-based line and character). */
function locations(response: LspLocationResponse): LspPlace[] {
  return locationList(response).flatMap((loc) => {
    const uri = loc.targetUri || loc.uri;
    const range = loc.targetSelectionRange || loc.targetRange || loc.range;
    if (!uri || !range) return [];
    return [{ file: uriPath(uri), line: range.start.line, character: range.start.character }];
  });
}

/** What a server is asked about the symbol at the cursor. */
type LspRelation = 'definition' | 'references' | 'implementation' | 'typeDefinition';

/** The places `relation` gives for what is at the cursor ([] for none), or null when the server cannot say. */
async function placesAt(client: LSPClient, view: EditorView, relation: LspRelation): Promise<LspPlace[] | null> {
  const plugin = LSPPlugin.get(view);
  if (!plugin || !capabilitiesOf(client)?.[`${relation}Provider`]) return null;
  client.sync();
  const params = {
    textDocument: { uri: plugin.uri },
    position: plugin.toPosition(view.state.selection.main.head),
    ...(relation === 'references' ? { context: { includeDeclaration: false } } : {}),
  };
  try {
    return locations(await client.request<unknown, LspLocationResponse>(`textDocument/${relation}`, params));
  } catch {
    return null;
  }
}

// ── Rename ──────────────────────────────────────────────────────────

/** A WorkspaceEdit's text edits by URI, from `changes` and `documentChanges`. */
function editsByUri(edit: LspWorkspaceEdit | null | undefined): Map<string, LspTextEdit[]> {
  const out = new Map<string, LspTextEdit[]>();
  const add = (uri: string | undefined, edits: LspTextEdit[] | undefined) => {
    if (uri && edits && edits.length) out.set(uri, [...(out.get(uri) || []), ...edits]);
  };
  for (const [uri, edits] of Object.entries((edit && edit.changes) || {})) add(uri, edits);
  for (const change of (edit && edit.documentChanges) || []) if (change && change.textDocument) add(change.textDocument.uri, change.edits);
  return out;
}

async function renameAt(view: EditorView, plugin: LSPPlugin, newName: string): Promise<void> {
  const pos = view.state.selection.main.head;
  plugin.client.sync();
  let response: LspWorkspaceEdit | null;
  try {
    response = await plugin.client.request<unknown, LspWorkspaceEdit | null>('textDocument/rename', { textDocument: { uri: plugin.uri }, position: plugin.toPosition(pos), newName });
  } catch (err) {
    plugin.reportError('Rename failed', err);
    return;
  }
  const byUri = editsByUri(response);
  if (!byUri.size) return;
  const workspace = present(workspaces.get(plugin.client), 'workspace');
  const closed: Record<string, LspTextEdit[]> = {};
  for (const [uri, edits] of byUri) {
    const file = workspace.getFile(uri);
    if (file) {
      const target = file.view;
      const doc = target.state.doc;
      const found = LSPPlugin.get(target);
      const targetPlugin = () => present(found, 'server plugin');
      target.dispatch({
        changes: edits.map((e) => ({ from: targetPlugin().fromPosition(e.range.start, doc), to: targetPlugin().fromPosition(e.range.end, doc), insert: e.newText })),
        userEvent: 'rename',
      });
    } else {
      closed[uriPath(uri)] = edits;
    }
  }
  if (!Object.keys(closed).length) return;
  // The main process asks first (a native dialog listing the files), then writes them.
  const result = await window.api.lspApplyEdits(closed, { title: `Rename to "${newName}"` });
  if (result?.error) plugin.reportError('Rename failed', new Error(result.error));
}

function promptRename(view: EditorView): boolean {
  const plugin = LSPPlugin.get(view);
  const word = view.state.wordAt(view.state.selection.main.head);
  if (!plugin || !word) return false;
  // A server that says what it can do, and not this.
  const capabilities = capabilitiesOf(plugin.client);
  if (capabilities && !capabilities.renameProvider) return false;
  const current = view.state.sliceDoc(word.from, word.to);
  const { close, result } = showDialog(view, {
    label: 'New name',
    input: { name: 'name', value: current },
    focus: true,
    submitLabel: 'Rename',
    class: 'cm-lsp-rename-panel',
  });
  void result.then((form) => {
    view.dispatch({ effects: close });
    const name = form && present(form.querySelector<HTMLInputElement>('[name="name"]'), 'name field').value.trim();
    if (name && name !== current) void renameAt(view, plugin, name);
  });
  return true;
}

// ── Format ──────────────────────────────────────────────────────────

/** Whether the server says it formats what is asked: `range`, or with none the whole document. */
function formats(client: LSPClient, range: { from: number; to: number } | null): boolean {
  const caps: Capabilities = capabilitiesOf(client) || {};
  return !!(range ? caps.documentRangeFormattingProvider : caps.documentFormattingProvider);
}

/** What the server is told to format: the document of `target`, or `range` of it. */
function formattingParams(plugin: LSPPlugin, target: EditorView, range: { from: number; to: number } | null): Record<string, unknown> {
  const options = { tabSize: target.state.tabSize, insertSpaces: !target.state.facet(indentUnit).includes('\t') };
  const doc = target.state.doc;
  const params: Record<string, unknown> = { textDocument: { uri: plugin.uri }, options };
  if (range) params.range = { start: plugin.toPosition(range.from, doc), end: plugin.toPosition(range.to, doc) };
  return params;
}

/** The server's formatting of `target` or of `range` of it: its edits applied, or false when it cannot. */
async function formatWith(client: LSPClient, target: EditorView, range: { from: number; to: number } | null): Promise<boolean> {
  const plugin = LSPPlugin.get(target);
  if (!plugin || !formats(client, range)) return false;
  plugin.client.sync();
  const doc = target.state.doc;
  const params = formattingParams(plugin, target, range);
  let edits: LspTextEdit[] | null;
  try {
    edits = await plugin.client.request<unknown, LspTextEdit[] | null>(range ? 'textDocument/rangeFormatting' : 'textDocument/formatting', params);
  } catch (err) {
    plugin.reportError('Format failed', err);
    return true;
  }
  if (!edits || !edits.length || target.state.doc !== doc) return true;
  target.dispatch({ changes: edits.map((e) => ({ from: plugin.fromPosition(e.range.start, doc), to: plugin.fromPosition(e.range.end, doc), insert: e.newText })), userEvent: 'format' });
  return true;
}

// ── An editor joins ─────────────────────────────────────────────────

const lspTheme = EditorView.theme({
  '.cm-tooltip.cm-tooltip-hover': { maxWidth: '640px', maxHeight: '360px', overflow: 'auto' },
  '.cm-lsp-documentation': { fontSize: '12px', lineHeight: '1.5' },
  '.cm-lsp-documentation h1, .cm-lsp-documentation h2, .cm-lsp-documentation h3, .cm-lsp-documentation h4': { fontSize: '12.5px', margin: '4px 0' },
  '.cm-lsp-documentation hr': { border: 'none', borderTop: '1px solid var(--cm-border, rgba(255, 255, 255, 0.12))', margin: '4px 0' },
  '.cm-lsp-documentation pre, .cm-lsp-documentation code': { fontFamily: 'var(--mono-font, SFMono-Regular, Menlo, monospace)', fontSize: '11.5px' },
});

/**
 * Join `view` (showing `session`'s file `file`) to its session's client.
 * Returns { extension, release, definitionAt, rename, format, capabilities }.
 */
function connect(view: EditorView, session: LspSession, { file, readOnly = false, onState = null }: { file: string; readOnly?: boolean; onState?: ((state: LspState) => void) | null }) {
  const entry = clientFor(session);
  entry.views.add(view);
  if (onState) {
    entry.listeners.add(onState);
    onState(entry.state);
  }
  const uri = fileUri(file);
  const extension = [entry.client.plugin(uri, session.languageId), hoverTooltips(), readOnly ? [] : [serverCompletion(), signatureHelp()], lspTheme];
  return {
    extension,
    release() {
      entry.views.delete(view);
      if (onState) entry.listeners.delete(onState);
    },
    /** The definitions at the cursor ([] for none), or null when the server cannot say. */
    definitionAt: (target: EditorView) => placesAt(entry.client, target, 'definition'),
    /** The usages, implementations or type of what is at the cursor, as definitionAt. */
    placesAt: (target: EditorView, relation: LspRelation) => placesAt(entry.client, target, relation),
    rename: (target: EditorView) => promptRename(target),
    canRename: () => !!capabilitiesOf(entry.client)?.renameProvider,
    /** The server's formatting of the document or of [from, to]: the edits applied, or false when it cannot. */
    format: (target: EditorView, range: { from: number; to: number } | null = null) => formatWith(entry.client, target, range),
    setOpener(opener: (path: string) => Promise<EditorView | null>) {
      present(workspaces.get(entry.client), 'workspace').opener = opener;
    },
  };
}

/** What an editor gets from joining its session's client. */
type LspConnection = ReturnType<typeof connect>;

export { connect, fileUri, uriPath, locations, editsByUri, AppWorkspace };
export type { LspSession, LspState, LspPlace, LspConnection, LspRelation };
