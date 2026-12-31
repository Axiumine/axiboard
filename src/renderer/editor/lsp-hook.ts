// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The part of the language servers every editor has (the client itself is
// an add-on, editor/addons/lsp.mjs, loaded when a server is there).
//
// An editor showing a file on disk (createCodeEditor's `file`, given by
// ViewerPanel) asks the main process for a server (lsp-open) when the
// "Language servers" preference is on. With one, it loads the client and
// joins it; without, the status bar says why (not installed, off for this
// project). One editor per file talks to the server: a second one on the same
// file waits and takes over when the first closes.
//
// Go to Definition (F12, Cmd/Ctrl+click): the server's answer when it has
// one, else the code graph's (codebase-memory-mcp). One place opens at once,
// several are listed; on the definition itself, its usages (go-to.ts). Go Back and Go Forward return (Ctrl+- and
// Ctrl+Shift+- on macOS, Alt+Left and Alt+Right elsewhere) through the
// editor's host (hooks.back / hooks.forward). Rename Symbol: F2.
import { StateField, StateEffect, Compartment } from '@codemirror/state';
import { EditorView, ViewPlugin, keymap } from '@codemirror/view';
import type { Optional } from '../../common/maybe';
import { present } from '../../common/present';
import { messageIn } from '../../common/unknown-values';
import type { DefinitionAnswer, LspOpenAnswer } from '../../common/ipc/types';
import { optionalApi } from '../state/optional-api';
import { loadAddon } from './addons';
import { effectsOf } from './effects';
import { editorContext, readPref, onPrefChange } from './prefs';
import type { EditorContext } from './prefs';
import { showEditorMenu } from './menu';
import { flash, isAtCursor, openPlace } from './places';
import type { Place } from './places';
import { goToRelated } from './go-to';
import { syntaxLint, syntaxLintCompartment } from './syntax-lint';
import type { connect, LspSession, LspState, LspPlace, LspConnection } from './addons/lsp';

/** What the status bar shows of the editor's server. */
type LspStatus = Optional<{
  label: string | null;
  state: string;
  message: string;
  unavailable: string;
  install: string;
  command: string;
  projectId: string;
  sessionId: string;
}>;

/** An answer that refuses says why in `unavailable`; an empty one refuses nothing. */
const isRefused = (answer: LspOpenAnswer): answer is Extract<LspOpenAnswer, { unavailable: string }> => !!answer.unavailable;

const lspCompartment = new Compartment();
const setLspStatus = StateEffect.define<LspStatus | null>();

/** What the status bar shows of the editor's server: null, or { label, state, message, unavailable, install, projectId, sessionId }. */
const lspStatus = StateField.define<LspStatus | null>({
  create: () => null,
  update(value, tr) {
    for (const e of effectsOf(tr)) if (e.is(setLspStatus)) return e.value;
    return value;
  },
});

const primaryByFile = new Map<string, LanguageServerLink>(); // file path → the plugin that talks to the server for it
const waitingByFile = new Map<string, Set<LanguageServerLink>>(); // file path → Set of plugins waiting for their turn

function waitFor(file: string, plugin: LanguageServerLink) {
  if (!waitingByFile.has(file)) waitingByFile.set(file, new Set());
  present(waitingByFile.get(file), 'waiting set').add(plugin);
}

function wakeNext(file: string) {
  const waiting = waitingByFile.get(file);
  if (!waiting || !waiting.size) return;
  const [first] = waiting;
  const next = present(first, 'the plugin that waits');
  waiting.delete(next);
  void next.attach();
}

class LanguageServerLink {
  declare view: EditorView;
  declare context: EditorContext;
  declare connection: LspConnection | null;
  declare destroyed: boolean;
  declare offPref: () => void;
  declare status: LspStatus | null | undefined;
  declare attaching: boolean | undefined;

  constructor(view: EditorView) {
    this.view = view;
    this.context = view.state.facet(editorContext);
    this.connection = null;
    this.destroyed = false;
    this.offPref = onPrefChange((name: string) => {
      if (name !== 'languageServers') return;
      if (readPref('languageServers')) void this.attach();
      else this.detach();
    });
  }

  /** Joins the file's server once the editor is made. */
  start() {
    if (this.usable()) void Promise.resolve().then(() => this.attach());
  }

  usable() {
    const c = this.context;
    return !!(c.file && !c.merge && !c.compact && typeof window !== 'undefined' && optionalApi()?.lspOpen);
  }

  setStatus(status: LspStatus | null) {
    this.status = status;
    if (this.destroyed) return;
    void Promise.resolve().then(() => {
      if (!this.destroyed) this.view.dispatch({ effects: setLspStatus.of(status) });
    });
  }

  /** No server for this file: nothing to hold, and a word of why when there is one to say. */
  refused(file: string, session: Extract<LspOpenAnswer, { unavailable: string }> | null) {
    this.attaching = false;
    if (primaryByFile.get(file) === this) primaryByFile.delete(file);
    // Nothing to say for a file no server is for, outside a project, or with the servers switched off.
    this.setStatus(!session || ['no-server', 'outside-project', 'switched-off'].includes(session.unavailable) ? null : { ...session, state: session.unavailable });
  }

  /** Whether this editor is to join a server now. */
  mayAttach(): boolean {
    return !this.destroyed && !this.connection && !this.attaching && this.usable() && readPref('languageServers');
  }

  /** Whether another editor of `file` talks to its server: this one then waits for its turn. */
  waitsForAnother(file: string): boolean {
    const primary = primaryByFile.get(file);
    if (!primary || primary === this) return false;
    waitFor(file, this);
    this.setStatus({ label: primary.status && primary.status.label, state: 'elsewhere', message: 'The language server is serving another editor of this file' });
    return true;
  }

  async attach() {
    if (!this.mayAttach()) return;
    const file = present(this.context.file, 'file');
    if (this.waitsForAnother(file)) return;
    this.attaching = true;
    primaryByFile.set(file, this);
    let session: LspOpenAnswer | null;
    try {
      session = await window.api.lspOpen(file);
    } catch (err) {
      session = { unavailable: 'error', error: messageIn(err) };
    }
    if (this.destroyed) {
      this.attaching = false;
      this.release();
      return;
    }
    if (!session || isRefused(session)) {
      this.refused(file, session);
      return;
    }
    this.setStatus({ ...session });
    await this.join(file, session);
  }

  /** Loads the client and joins it to `session`, unless the editor closed meanwhile. */
  async join(file: string, session: LspSession) {
    let addon: { connect: typeof connect };
    try {
      addon = await loadAddon<{ connect: typeof connect }>('lsp');
    } catch (err) {
      this.attaching = false;
      this.setStatus({ ...session, state: 'error', message: messageIn(err) });
      return;
    }
    this.attaching = false;
    if (this.destroyed) {
      this.release();
      return;
    }
    this.connection = addon.connect(this.view, session, {
      file,
      readOnly: !!this.context.readOnly,
      onState: (state: LspState) => this.setStatus({ ...session, ...state }),
    });
    // The server's diagnostics replace the editor's own JSON and YAML ones.
    this.view.dispatch({ effects: [lspCompartment.reconfigure(this.connection.extension), syntaxLintCompartment.reconfigure([])] });
  }

  detach() {
    if (this.connection) {
      this.view.dispatch({ effects: [lspCompartment.reconfigure([]), syntaxLintCompartment.reconfigure(this.context.compact ? [] : syntaxLint())] });
      this.connection.release();
      this.connection = null;
    }
    this.release();
    this.setStatus(null);
  }

  release() {
    // An editor with no file on disk was never a server's.
    const { file } = this.context;
    if (!file) return;
    waitingByFile.get(file)?.delete(this);
    if (primaryByFile.get(file) === this) {
      primaryByFile.delete(file);
      wakeNext(file);
    }
  }

  destroy() {
    this.destroyed = true;
    this.offPref();
    if (this.connection) this.connection.release();
    this.connection = null;
    this.release();
  }
}

const languageServerLink = ViewPlugin.define((view) => {
  const link = new LanguageServerLink(view);
  link.start();
  return link;
});

/** The editor's link to its server, or null. */
function linkOf(view: EditorView | null | undefined): LanguageServerLink | null {
  return view && typeof view.plugin === 'function' ? view.plugin(languageServerLink) : null;
}

// ── Go to Definition ────────────────────────────────────────────────

/** Several places: a menu at the cursor. */
function choosePlace(view: EditorView, places: Place[]) {
  const context = view.state.facet(editorContext);
  const coords = view.coordsAtPos(view.state.selection.main.head) || { left: 100, bottom: 100 };
  const short = (f: string) => (context.file && f.startsWith(context.file.slice(0, context.file.lastIndexOf('/') + 1)) ? f.slice(context.file.lastIndexOf('/') + 1) : f.split('/').slice(-2).join('/'));
  const named = (p: Place) => (p.name ? `${p.name}  ` : '');
  showEditorMenu(
    places.slice(0, 20).map((p) => ({
      label: `${named(p)}${short(p.file)}:${p.line + 1}`,
      hint: p.label || '',
      run: () => openPlace(view, p),
    })),
    { x: coords.left, y: coords.bottom + 2 },
    { onClose: () => view.focus() },
  );
}

/** Go to the definitions found; from a definition itself, to its usages. */
function goToPlaces(view: EditorView, places: Place[], connection: LspConnection | null | undefined): Promise<void> | void {
  const [first] = places;
  if (first && places.every((place) => isAtCursor(view, place))) return goToRelated(view, 'usages', connection);
  if (first && places.length === 1) return openPlace(view, first);
  choosePlace(view, places);
}

/** Why the code graph gives no definition. */
function whyNoDefinition(result: DefinitionAnswer | null): string {
  if (result && result.error === 'not-indexed') return 'Not in the code graph: index the project in Node Knowledge';
  return (result && result.message) || 'No definition found';
}

/** A place of the code graph (1-based) as the editor's (0-based). */
function graphPlace(l: DefinitionAnswer['locations'][number]): Place {
  return { file: l.file, line: Math.max(0, l.line - 1), ...(l.column ? { character: l.column - 1 } : {}), name: l.name, label: l.label };
}

/** The code graph's definition of the name at the cursor, or why there is none; `places` is what the server said. */
async function graphDefinition(view: EditorView, here: string, places: Place[] | null, connection: LspConnection | null | undefined): Promise<void> {
  const word = view.state.wordAt(view.state.selection.main.head);
  if (!word) {
    flash(view, 'No name under the cursor');
    return;
  }
  if (!optionalApi()?.editorFindDefinition) return;
  const result = await window.api.editorFindDefinition(here, view.state.sliceDoc(word.from, word.to));
  if (!result || result.error) {
    flash(view, places ? 'No definition found' : whyNoDefinition(result));
    return;
  }
  await goToPlaces(view, result.locations.map(graphPlace), connection);
}

/** A jump of the server's into another file opens it where this editor is. */
function giveOpener(connection: LspConnection | null | undefined, { hooks }: EditorContext): void {
  const openLocation = hooks?.openLocation?.bind(hooks);
  if (connection?.setOpener && openLocation) connection.setOpener((file) => openLocation(file, {}));
}

/** The server's definition of what is at the cursor, else the code graph's. */
async function showDefinition(view: EditorView, here: string, context: EditorContext): Promise<void> {
  const connection = linkOf(view)?.connection;
  const places: Place[] | null = connection ? await connection.definitionAt(view) : null;
  if (!places || !places.length) {
    await graphDefinition(view, here, places, connection);
    return;
  }
  giveOpener(connection, context);
  await goToPlaces(view, places, connection);
}

/** F12: the server's definition, else the code graph's; on the definition itself, its usages. */
function goToDefinition(view: EditorView): boolean {
  const context = view.state.facet(editorContext);
  const { file: here } = context;
  if (!here) return false;
  void showDefinition(view, here, context);
  return true;
}

/** F2: rename with the server, when it can. */
function renameSymbol(view: EditorView): boolean {
  const link = linkOf(view);
  if (!link || !link.connection || view.state.readOnly) return false;
  return link.connection.rename(view);
}

function goBack(view: EditorView): boolean {
  const { hooks } = view.state.facet(editorContext);
  return !!(hooks && hooks.back && hooks.back());
}

function goForward(view: EditorView): boolean {
  const { hooks } = view.state.facet(editorContext);
  return !!(hooks && hooks.forward && hooks.forward());
}

const definitionKeys = keymap.of([
  { key: 'F12', run: goToDefinition, preventDefault: true },
  { key: 'F2', run: renameSymbol, preventDefault: true },
  { mac: 'Ctrl--', win: 'Alt-ArrowLeft', linux: 'Alt-ArrowLeft', run: goBack, preventDefault: true },
  { mac: 'Ctrl-Shift--', win: 'Alt-ArrowRight', linux: 'Alt-ArrowRight', run: goForward, preventDefault: true },
]);

// Cmd+click (Ctrl+click on Windows and Linux) goes to the definition of what it hits.
const definitionClick = EditorView.domEventHandlers({
  mousedown(event, view) {
    const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
    if (event.button !== 0 || !(mac ? event.metaKey : event.ctrlKey) || event.altKey || event.shiftKey) return false;
    if (!view.state.facet(editorContext).file) return false;
    const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
    if (pos === null) return false;
    event.preventDefault();
    view.dispatch({ selection: { anchor: pos } });
    goToDefinition(view);
    return true;
  },
});

/** What an editor needs for its language server: the link, the compartment, the status, the keys. */
function languageServerSupport() {
  return [lspStatus, lspCompartment.of([]), languageServerLink, definitionKeys, definitionClick];
}

/** The server's link of an editor (for the status bar and the menus). */
function languageServerOf(view: EditorView | null | undefined) {
  const link = linkOf(view);
  return link ? { status: present(view, 'view').state.field(lspStatus, false), connection: link.connection, context: link.context, retry: () => link.attach() } : null;
}

export { languageServerSupport, lspStatus, goToDefinition, renameSymbol, goBack, goForward, languageServerOf, linkOf, flash };
export type { LspStatus, LspPlace };
