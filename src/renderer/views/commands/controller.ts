// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Commands palette's state and actions, as command-catalog-view.js keeps
// them: the CLIs that have a catalog, the button in the terminal header, and
// the open palette (its session, catalog, tab, search, selection, the
// question it asks before a pick, pinned or in a window of its own). The
// React view (CommandPalette.tsx) draws its snapshot; render() makes a new one
// where the legacy view drew, with the same focus rule: a draw that does not
// focus the search drops the focus, as the legacy innerHTML did.
import * as CatalogModel from '../../../../shared/src/command-catalog-model';
import type { ChatInsertKind } from '../chat/chat-insert';
import type { CommandCatalog, CommandDoc, CatalogSessionState } from '../../../../shared/src/command-catalog-model';
import { followKeys, isShortcut } from '../../app/shortcuts/bindings';
import { nodeOf } from '../../ui/event-target';
import { listenOnBothWindows, activeElementInPage } from '../sidebar/owner-document';
import { ICONS } from '../../ui/icons';
import { cleanDisplayName } from '../../ui/utils';
import { flashButtonText } from '../viewer/viewer-toolbar';
import { INSTALLERS_TAB, InstallersController } from './installers-controller';
import { paletteKey } from './palette-keys';
import { openSkillFile, readSkillUsage, unusedOnly } from './skill-usage';
import type { SkillUsageMap } from '../../../common/ipc/commands-api';

const ENTER_AFTER_MS = 80;
const COMMAND_PALETTE_PIN_KEY = 'commandPalette.pinned';

export type Session = { sessionId?: string; runtime?: string; type?: string; name?: string | null; aiTitle?: string | null; summary?: string | null; projectPath?: string };
/** `shadow`: the session is in a window of its own, and its terminal here is not the one the user sees. */
export type TerminalEntry = { session?: Session; terminal?: { focus(): void }; shadow?: boolean };

/** Where the palette gets the session in front and its state: the shell's globals, or commands-window.js's. */
export interface PaletteHost {
  inWindow: boolean;
  isMac(): boolean;
  activeSessionId(): string | null;
  openSessions(): Map<string, TerminalEntry>;
  sessionMap(): Map<string, Session>;
  attention(): Set<string>;
  busy(): Map<string, boolean>;
  /** Puts the text in the session's Chat; false when the session is not in Chat mode. */
  chatInsert?(sessionId: string, text: string, kind: ChatInsertKind): boolean | Promise<boolean>;
}

interface CatalogApi {
  getCommandCatalogClis(): Promise<string[] | null>;
  getCommandCatalog(sessionId: string, options: { cli?: string; runtime: string }): Promise<CommandCatalog | null>;
  openFileWindow(filePath: string): Promise<unknown>;
  sendInput(sessionId: string, text: string): void;
  writeClipboard(text: string): Promise<unknown>;
  openExternal(url: string): void;
  openCommandsWindow(info: { sessionId: string; runtime: string | null; type: string | null; title: string; cli: string | null; folder?: string }): void;
  onCommandCatalogUpdated?: (listener: (info: { cli?: string } | null) => void) => unknown;
}

const api = (): CatalogApi => window.api;
/** The shared catalog model (command-catalog-model.ts), as the phone uses it. */
const model = (): typeof CatalogModel => CatalogModel;

/** `expect`: what comes of the action. A question that has it opens as a dialog (InstallDialog.tsx), the others in the details. */
export type Confirm = { id: string; action: 'run' | 'insert' | 'background' | 'delete'; question: string | null; expect?: string; done?: boolean };

export type Palette = {
  sessionId: string;
  catalog: CommandCatalog | null;
  /** While there is no catalog: still loading, or none for the session. */
  empty: 'loading' | 'none' | null;
  tab: string | null;
  query: string;
  selected: number;
  cli: string | undefined;
  confirm: Confirm | null;
  anchor: HTMLElement | null;
  window: boolean;
  pinned: boolean;
  /** By entry id, the use and the file of the user's own skills; null when not read. */
  usage: SkillUsageMap | null;
  /** "Not used" is on: the skills tab lists only those. */
  unused: boolean;
};

export type Snapshot = {
  palette: Palette | null;
  clis: string[];
  /** After this draw: focus the search, or drop a focus left inside the palette. */
  focus: 'search' | 'drop' | null;
  seq: number;
};

function commandPalettePinned(): boolean {
  try { return typeof localStorage !== 'undefined' && localStorage.getItem(COMMAND_PALETTE_PIN_KEY) === '1'; } catch { return false; }
}

function setCommandPalettePinned(pinned: boolean): void {
  try {
    if (typeof localStorage === 'undefined') return;
    if (pinned) localStorage.setItem(COMMAND_PALETTE_PIN_KEY, '1');
    else localStorage.removeItem(COMMAND_PALETTE_PIN_KEY);
  } catch { /* as the legacy view */ }
}

/** The text of a command on the clipboard. The commands window (commands.html) has no file viewer, so no flash there. */
async function copyInsertion(text: string, el: HTMLElement | null, inWindow: boolean): Promise<void> {
  await api().writeClipboard(text.trimEnd());
  const btn = el?.querySelector<HTMLElement>('[data-act="copy"]');
  if (btn && !inWindow) flashButtonText(btn, 'Copied');
}

/** Under the button, its right edge on the button's, inside the window. */
function placeUnder(el: HTMLElement, button: HTMLElement | null): void {
  const anchor = button && button.offsetParent ? button.getBoundingClientRect() : null;
  const width = Math.min(720, window.innerWidth - 16);
  const height = el.offsetHeight || Math.min(560, window.innerHeight - 72);
  el.style.width = `${width}px`;
  const right = anchor ? anchor.right : window.innerWidth - 8;
  el.style.left = `${Math.max(8, Math.min(right - width, window.innerWidth - width - 8))}px`;
  const below = anchor ? anchor.bottom + 6 : 48;
  el.style.top = `${Math.max(8, Math.min(below, window.innerHeight - height - 8))}px`;
}

/** What a palette opens with: the session's catalog (null when it cannot be read) and the use of its skills, read together. */
async function readPalette(sessionId: string, cli: string | undefined, runtime: string): Promise<[CommandCatalog | null, SkillUsageMap | null]> {
  const usage = readSkillUsage(sessionId, runtime);
  let catalog: CommandCatalog | null = null;
  try {
    catalog = await api().getCommandCatalog(sessionId, cli ? { cli, runtime } : { runtime });
  } catch {
    catalog = null;
  }
  return [catalog, await usage];
}

export class CommandPaletteController {
  readonly host: PaletteHost;
  /** The last tab, which has a list of its own (installers-controller.ts). */
  readonly installers = new InstallersController(this);
  clis: string[] = [];
  button: HTMLButtonElement | null = null;
  palette: Palette | null = null;
  /** The palette's element once drawn, for a click outside and the placement. */
  el: HTMLElement | null = null;
  private snapshot: Snapshot = { palette: null, clis: [], focus: null, seq: 0 };
  private readonly listeners = new Set<() => void>();
  private readonly onOutside = (event: Event) => this.outside(event);
  private readonly onResize = () => this.place();
  /** Unsubscribes of the listeners an open palette has (a click outside, a resize), heard in both windows. */
  private stopListening: (() => void)[] = [];

  constructor(host: PaletteHost) {
    this.host = host;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  getSnapshot = (): Snapshot => this.snapshot;

  private emit(focus: Snapshot['focus']): void {
    this.snapshot = { palette: this.palette ? { ...this.palette } : null, clis: [...this.clis], focus, seq: this.snapshot.seq + 1 };
    for (const listener of [...this.listeners]) listener();
  }

  /** Draws again and leaves the focus where it is. */
  redraw(): void {
    this.emit(null);
  }

  /** The session in front: its id now, the session, its terminal entry. */
  target(): { sessionId: string; session: Session; entry: TerminalEntry | null } | null {
    const activeSessionId = this.host.activeSessionId();
    if (!activeSessionId) return null;
    const entry = this.host.openSessions().get(activeSessionId) || null;
    const session = (entry && entry.session) || this.host.sessionMap().get(activeSessionId) || null;
    if (!session) return null;
    return { sessionId: session.sessionId || activeSessionId, session, entry };
  }

  hasCatalog(session: Session | null): boolean {
    if (!session) return false;
    if (session.type === 'terminal') return this.clis.length > 0;
    return this.clis.includes(session.runtime || 'claude');
  }

  state(sessionId: string): CatalogSessionState {
    if (this.host.attention().has(sessionId)) return 'attention';
    if (this.host.busy().get(sessionId) === true) return 'busy';
    return 'idle';
  }

  async loadClis(): Promise<void> {
    try {
      this.clis = (await api().getCommandCatalogClis()) || [];
    } catch {
      this.clis = [];
    }
  }

  /** The button in the terminal header (main window), before the project files button. */
  async initButton(onClick: () => void): Promise<void> {
    const controls = document.getElementById('terminal-header-controls');
    if (!controls || this.button) return;
    const btn = document.createElement('button');
    this.button = btn;
    btn.id = 'command-catalog-btn';
    btn.type = 'button';
    followKeys('commands', (keys) => { btn.title = `Commands${keys}`; });
    btn.setAttribute('aria-label', 'Commands');
    btn.setAttribute('aria-haspopup', 'dialog');
    btn.setAttribute('aria-expanded', 'false');
    btn.innerHTML = ICONS.commands(16);
    btn.style.display = 'none';
    btn.addEventListener('click', onClick);
    const before = document.getElementById('project-files-btn') || document.getElementById('terminal-stop-btn');
    controls.insertBefore(btn, before || null);
    await this.loadClis();
    this.updateButton();
  }

  /** Show the button for the session in front; a palette on another session closes, or, pinned, follows. */
  updateButton(): void {
    if (!this.button) return;
    const target = this.target();
    const shown = !!target && this.hasCatalog(target.session);
    this.button.style.display = shown ? '' : 'none';
    if (!this.palette || (target && target.sessionId === this.palette.sessionId)) return;
    if (this.palette.pinned && shown) void this.open();
    else this.close();
  }

  toggle(): void {
    if (this.host.inWindow) return;
    if (this.palette) this.close();
    else void this.open();
  }

  async open(options: { cli?: string; anchor?: HTMLElement | null } = {}): Promise<void> {
    const target = this.target();
    if (!target || !this.hasCatalog(target.session)) return;
    this.close();
    const isShell = target.session.type === 'terminal';
    // As the legacy view: the palette is closed by now, so a shell starts on the first CLI.
    const cli = options.cli || (isShell ? this.clis[0] : undefined);
    const runtime = isShell ? 'terminal' : target.session.runtime || 'claude';
    const inWindow = this.host.inWindow;
    const palette: Palette = {
      sessionId: target.sessionId, catalog: null, empty: 'loading', tab: null, query: '', selected: 0, cli, confirm: null,
      anchor: options.anchor || null, window: inWindow, pinned: !inWindow && commandPalettePinned(), usage: null, unused: false,
    };
    this.palette = palette;
    this.emit(null);
    this.button?.setAttribute('aria-expanded', 'true');
    this.button?.classList.add('active');
    this.stopListening = [
      listenOnBothWindows('document', 'mousedown', this.onOutside, { capture: true }),
      listenOnBothWindows('window', 'resize', this.onResize),
    ];
    const [catalog, usage] = await readPalette(target.sessionId, cli, runtime);
    if (this.palette !== palette) return;
    if (!catalog) {
      palette.empty = 'none';
      this.emit(null);
      return;
    }
    palette.usage = usage;
    palette.catalog = catalog;
    palette.empty = null;
    palette.cli = catalog.cli;
    palette.tab = (model().tabsFor(catalog)[0] || { id: null }).id || null;
    this.render(true);
  }

  close(): void {
    if (!this.palette) return;
    this.palette = null;
    this.el = null;
    this.installers.leave();
    this.emit(null);
    this.stopListening.forEach((stop) => stop());
    this.stopListening = [];
    if (this.button) {
      this.button.setAttribute('aria-expanded', 'false');
      this.button.classList.remove('active');
    }
  }

  /** A click outside: the palette closes, unless pinned, in a window of its own or asking in a dialog. */
  outside(event: { target: EventTarget | null }): void {
    const p = this.palette;
    if (!p || p.pinned || p.window || p.confirm?.expect) return;
    const node = nodeOf(event.target);
    if ([this.el, p.anchor ?? this.button].some(el => el?.contains(node))) return;
    this.close();
  }

  place(): void {
    const p = this.palette;
    if (p && !p.window && this.el) placeUnder(this.el, p.anchor || this.button);
  }

  /** The tabs of the catalog, and the installers'. */
  tabs(): { id: string; label: string }[] {
    return [...model().tabsFor(this.palette?.catalog), { id: INSTALLERS_TAB, label: 'Installers' }];
  }

  onInstallers(): boolean {
    return this.palette?.tab === INSTALLERS_TAB;
  }

  /** How many rows the list has, whichever the tab. */
  count(): number {
    return this.onInstallers() ? this.installers.shown().length : this.entries().length;
  }

  /** The commands shown: the tab's, matching the search. */
  entries(): CommandDoc[] {
    const p = this.palette;
    if (!p || !p.catalog || this.onInstallers()) return [];
    const M = model();
    return unusedOnly(p, M.searchCommands(p.catalog.entries, p.query, {
      tab: p.query ? null : p.tab,
      tabs: M.tabsFor(p.catalog).map((t) => t.id),
    }));
  }

  /** Where the legacy view drew the palette. */
  render(focusSearch = false): void {
    const p = this.palette;
    if (!p || !p.catalog) return;
    const count = this.count();
    if (p.selected >= count) p.selected = Math.max(0, count - 1);
    // What is being written in the installers' form keeps the focus.
    if (focusSearch) this.emit('search');
    else this.emit(this.onInstallers() ? null : 'drop');
  }

  // --- What the palette's controls do ---

  setQuery(value: string): void {
    const p = this.palette;
    if (!p) return;
    p.query = value; p.selected = 0; p.confirm = null;
    this.render(true);
  }

  pickTab(tab: string): void {
    const p = this.palette;
    if (!p) return;
    p.tab = tab; p.selected = 0; p.confirm = null;
    this.render(true);
    if (this.onInstallers()) void this.installers.open();
  }

  pickCli(cli: string): void {
    const p = this.palette;
    if (!p || !p.catalog) return;
    if (cli !== p.catalog.cli) void this.open({ cli, anchor: p.anchor });
  }

  clickRow(index: number): void {
    const p = this.palette;
    if (!p) return;
    if (index === p.selected && !this.installers.draft) { void this.act('primary'); return; }
    this.select(index);
  }

  select(index: number): void {
    const p = this.palette;
    if (!p) return;
    this.installers.leave();
    p.selected = index; p.confirm = null;
    this.render(true);
  }

  togglePin(): void {
    const p = this.palette;
    if (!p) return;
    p.pinned = !p.pinned;
    setCommandPalettePinned(p.pinned);
    this.render(true);
  }

  closeTool(): void {
    const p = this.palette;
    if (!p) return;
    if (p.window) { window.close(); return; }
    const sessionId = p.sessionId;
    this.close();
    this.focusTerminal(sessionId);
  }

  /** The palette's session in a window of its own (main.js openCommandsWindow); the one in the page closes. */
  openInWindow(): void {
    const p = this.palette;
    if (!p) return;
    const target = this.target();
    const session: Session = target && target.sessionId === p.sessionId ? target.session : (this.host.sessionMap().get(p.sessionId) || {});
    const title = cleanDisplayName(session.name || session.aiTitle || session.summary || '');
    api().openCommandsWindow({
      sessionId: p.sessionId,
      runtime: session.runtime || null,
      type: session.type || null,
      title: title || '',
      cli: p.catalog && p.catalog.target === 'terminal' ? p.catalog.cli : null,
      ...(session.projectPath && { folder: session.projectPath }),
    });
    this.close();
  }

  key(event: KeyboardEvent): void {
    paletteKey(this, event);
  }

  focusTerminal(sessionId: string): void {
    const entry = this.host.openSessions().get(sessionId) || this.host.openSessions().get(this.host.activeSessionId() || '');
    if (entry && entry.terminal) entry.terminal.focus();
  }

  /** Insert, copy, run (asking first when the rules say so), confirm or cancel that question, open the docs. */
  async act(requested: string): Promise<void> {
    const p = this.palette;
    if (!p || !p.catalog) return;
    if (this.onInstallers()) { await this.installers.act(requested); return; }
    const M = model();
    const entry = this.entries()[p.selected];
    if (!entry) return;
    const state = this.state(p.sessionId);
    const insertion = M.insertionFor(entry, { target: p.catalog.target });
    let action: string | null = requested;
    if (action === 'cancel') { p.confirm = null; this.render(true); return; }
    if (action === 'open-file') { await openSkillFile(p.usage?.[entry.id]?.file); return; }
    if (action === 'docs') { if (entry.docUrl) api().openExternal(entry.docUrl); return; }
    if (action === 'primary') action = insertion ? insertion.mode : null;
    if (!action) return;
    if (action === 'confirm') {
      if (!p.confirm || p.confirm.id !== entry.id) return;
      action = p.confirm.action;
      p.confirm = { ...p.confirm, done: true };
    }
    const confirmed = !!(p.confirm && p.confirm.done && p.confirm.id === entry.id);
    if (action === 'copy') {
      if (insertion) await copyInsertion(insertion.text, this.el, this.host.inWindow);
      return;
    }
    if (!insertion || insertion.mode !== 'insert') return;
    const target = this.target();
    const sessionId = target ? target.sessionId : p.sessionId;
    // In Chat mode Insert goes to the box on screen, so no question about the terminal.
    let inChat = action === 'insert' && (this.host.chatInsert?.(sessionId, insertion.text, 'command') ?? false);
    if (typeof inChat !== 'boolean') inChat = await inChat;
    if (action === 'run') {
      const run = M.canRun(entry, { target: p.catalog.target, state });
      if (!run.ok) return;
      const question = M.needsConfirm(entry);
      if (question && !confirmed) { p.confirm = { id: entry.id, action: 'run', question }; this.render(true); return; }
    } else if (!inChat && action === 'insert' && state === 'attention' && !confirmed) {
      p.confirm = { id: entry.id, action: 'insert', question: M.stateNotice(entry, state) };
      this.render(true);
      return;
    }
    if (p.pinned || p.window) { p.confirm = null; this.render(); } else this.close();
    if (inChat) return;
    this.send(sessionId, insertion.text, { run: action === 'run' });
    this.focusTerminal(sessionId);
  }

  /** Type a picked command into a session; with `run`, press Enter a moment later. */
  send(sessionId: string, text: string, { run = false } = {}): void {
    api().sendInput(sessionId, text);
    if (run) window.setTimeout(() => api().sendInput(sessionId, '\r'), ENTER_AFTER_MS);
  }

  /** Newer docs were read: an open palette of that CLI shows them, keeping its place. */
  async catalogUpdated(info: { cli?: string } | null): Promise<void> {
    const p = this.palette;
    if (!p || !p.catalog || (info && info.cli && info.cli !== p.catalog.cli)) return;
    let catalog: CommandCatalog | null = null;
    try {
      catalog = await api().getCommandCatalog(p.sessionId, p.catalog.target === 'terminal' ? { cli: p.catalog.cli, runtime: 'terminal' } : { runtime: p.catalog.cli });
    } catch {
      return;
    }
    if (this.palette !== p || !catalog) return;
    if (this.onInstallers()) { p.catalog = catalog; this.redraw(); return; }
    const selectedId = (this.entries()[p.selected] || { id: undefined }).id;
    p.catalog = catalog;
    const at = this.entries().findIndex((e) => e.id === selectedId);
    p.selected = at >= 0 ? at : 0;
    const search = this.el?.querySelector('.cmdp-search');
    this.render(!!search && activeElementInPage() === search);
  }

  /** The Commands shortcut, from anywhere in the window. */
  isPaletteKey(event: KeyboardEvent): boolean {
    return isShortcut('commands', event);
  }
}
