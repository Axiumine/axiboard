// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The terminal's Commands palette in React: what command-catalog-view.js
// draws (a dialog at the end of the body: the search, the CLIs of a shell,
// the tools, the tabs, the list, the details of the selected entry, the
// footer and the notes), drawn from the controller's snapshot
// (controller.ts). CommandsWindow is commands.html (commands-window.js),
// CommandsMain the palette under the main window's terminal header. Same DOM,
// focus, saved pin, api calls and timers as the legacy view: its goldens
// (testing/golden/r2/__goldens__/commands-*.json) pin it.
import * as React from 'react';
import { createPortal } from 'react-dom';
import { CommandPaletteController } from './controller';
import { insertFromElsewhere, insertIntoChat } from '../chat/chat-insert';
import type { ChatInsertKind } from '../chat/chat-insert';
import { InstallersBody, InstallersTools } from './InstallersTab';
import { Details } from './CommandDetails';
import { toggleUnused, UnusedToggle, UsageLine } from './skill-usage';
import { PaletteFoot, PaletteHead, PaletteNotes } from './palette-frame';
import * as CatalogModel from '../../../../shared/src/command-catalog-model';
import { present } from '../../../common/present';
import { maybe } from '../../../common/maybe';
import { app, attentionSessions, openSessions, sessionBusyState, sessionMap } from '../../app/shell/state';
import { platformIsMac } from '../../terminal/terminal-manager';
import type { CommandCatalog, CommandDoc, CatalogSessionState } from '../../../../shared/src/command-catalog-model';
import type { SkillUsageMap } from '../../../common/ipc/commands-api';
import type { Palette, PaletteHost, Session, Snapshot, TerminalEntry } from './controller';
import { activeElementInPage } from '../sidebar/owner-document';
import { registerKeys } from '../../app/keymap/keymap';
import { pageBody } from '../../ui/overlay-target';

export { Details } from './CommandDetails';

const model = (): typeof CatalogModel => CatalogModel;

function Row({ entry, index, selected, version, usage, onClick }: Readonly<{ entry: CommandDoc; index: number; selected: boolean; version: string | undefined; usage: SkillUsageMap | null; onClick: () => void }>) {
  const badges = model()
    .badgesOf(entry, version)
    .filter((b) => b.id === 'danger' || b.id === 'newer' || b.id === 'source' || b.id === 'bundled');
  return (
    <button type="button" className={`cmdp-row${selected ? ' selected' : ''}`} role="option" aria-selected={selected} data-index={index} onClick={onClick}>
      <span className="cmdp-row-top">
        <span className="cmdp-cmd">{entry.command}</span>
        {entry.inputArgs ? <span className="cmdp-args">{entry.inputArgs}</span> : null}
        {badges.map((b, i) => (
          <span key={i} className={`cmdp-badge cmdp-badge--${b.id}`}>
            {b.label}
          </span>
        ))}
      </span>
      <span className="cmdp-desc">{entry.description}</span>
      <UsageLine usage={usage} id={entry.id} />
    </button>
  );
}

/** The row of the tabs; on the installers', their categories and the button that adds one. A search in the others looks in all of them, so it hides it. */
function TabRow({ palette, controller }: Readonly<{ palette: Palette; controller: CommandPaletteController }>) {
  const installers = controller.onInstallers();
  if (palette.query && !installers) return null;
  const tabs = (
    <div className="kn-seg cmdp-tabs" role="tablist">
      {controller.tabs().map((t) => (
        <button key={t.id} type="button" role="tab" className={`kn-seg-btn${t.id === palette.tab ? ' active' : ''}`} aria-selected={t.id === palette.tab} data-tab={t.id} onClick={() => controller.pickTab(t.id)}>
          {t.label}
        </button>
      ))}
    </div>
  );
  if (installers)
    return (
      <div className="cmdp-tabrow">
        {tabs}
        <InstallersTools installers={controller.installers} />
      </div>
    );
  // Without the filter the tabs stand alone, as they always did.
  if (palette.tab !== 'custom' || !palette.usage) return tabs;
  return (
    <div className="cmdp-tabrow">
      {tabs}
      <UnusedToggle usage={palette.usage} on={palette.unused} onToggle={() => toggleUnused(controller)} />
    </div>
  );
}

function CommandsBody({ catalog, version, palette, controller }: Readonly<{ catalog: CommandCatalog; version: string | undefined; palette: Palette; controller: CommandPaletteController }>) {
  const entries = controller.entries();
  const act = (action: string) => {
    void controller.act(action);
  };
  return (
    <div className="cmdp-body">
      <div className="cmdp-list" role="listbox" aria-label="Commands">
        {entries.length ? entries.map((e, i) => <Row key={e.id} entry={e} index={i} selected={i === palette.selected} version={version} usage={palette.usage} onClick={() => controller.clickRow(i)} />) : <div className="cmdp-empty">Nothing matches.</div>}
      </div>
      <div className="cmdp-details">
        <Details entry={entries[palette.selected]} catalog={catalog} state={controller.state(palette.sessionId)} palette={palette} isMac={controller.host.isMac()} act={act} />
      </div>
    </div>
  );
}

function PaletteBody({ palette, snap, controller }: Readonly<{ palette: Palette; snap: Snapshot; controller: CommandPaletteController }>) {
  const catalog = present(palette.catalog, 'catalog');
  const isMac = controller.host.isMac();
  const read = maybe(catalog.version);
  const version = read?.session || read?.installed;
  const installers = controller.onInstallers();
  return (
    <>
      <PaletteHead catalog={catalog} palette={palette} snap={snap} controller={controller} />
      <TabRow palette={palette} controller={controller} />
      {installers ? <InstallersBody palette={palette} controller={controller} /> : <CommandsBody catalog={catalog} version={version} palette={palette} controller={controller} />}
      <PaletteFoot catalog={catalog} version={version} palette={palette} isMac={isMac} />
      {installers ? null : <PaletteNotes notes={catalog.notes} />}
    </>
  );
}

/** The selected row, brought into sight where the page can scroll to it. */
function showSelectedRow(el: HTMLElement): void {
  const row = el.querySelector<HTMLElement>('.cmdp-row.selected');
  if (typeof row?.scrollIntoView === 'function') row.scrollIntoView({ block: 'nearest' });
}

/** The legacy view drew the palette anew: what had the focus was gone. */
function dropFocus(): void {
  const active: (Element & { blur?(): void }) | null = activeElementInPage();
  active?.blur?.();
}

/** What follows a draw of the palette: the selected row in sight, the search as the palette has it, and the focus. */
function afterDraw(el: HTMLElement, query: string, focus: Snapshot['focus']): void {
  showSelectedRow(el);
  const search = el.querySelector<HTMLInputElement>('.cmdp-search');
  // Uncontrolled, as the legacy input (no value attribute): the search is set here.
  if (search && search.value !== query) search.value = query;
  if (focus === 'search' && search) {
    search.focus();
    const end = search.value.length;
    search.setSelectionRange(end, end);
  } else if (focus === 'drop' && el.contains(activeElementInPage())) dropFocus();
}

/** The palette, at the end of the body, while one is open. */
export function CommandPaletteView({ controller }: { controller: CommandPaletteController }): React.ReactElement | null {
  const snap = React.useSyncExternalStore(controller.subscribe, controller.getSnapshot);
  const ref = React.useRef<HTMLDivElement | null>(null);
  const palette = snap.palette;

  React.useLayoutEffect(() => {
    const el = ref.current;
    controller.el = el;
    if (!el || !palette) return;
    controller.place();
    if (palette.catalog) afterDraw(el, palette.query, snap.focus);
  }, [snap, controller, palette]);

  if (!palette) return null;
  const content = palette.catalog ? <PaletteBody palette={palette} snap={snap} controller={controller} /> : <div className="cmdp-loading">{palette.empty === 'none' ? 'No commands for this session.' : 'Loading commands…'}</div>;
  return createPortal(
    <div className={palette.window ? 'cmdp cmdp--window' : 'cmdp'} role="dialog" aria-label="Commands" ref={ref}>
      {content}
    </div>,
    pageBody(),
    `cmdp-${palette.sessionId}`,
  );
}

type IpcApi = {
  onCliBusyState?(listener: (sessionId: unknown, busy: unknown) => void): unknown;
  onTerminalNotification?(listener: (sessionId: unknown, message: unknown, kind: unknown) => void): unknown;
  onCommandCatalogUpdated?(listener: (info: { cli?: string } | null) => void): unknown;
  platform?: unknown;
  insertInChat(sessionId: string, text: string, kind: ChatInsertKind): Promise<boolean>;
  onChatInsertRequest?(listener: (request: ChatInsertRequest) => void): unknown;
  answerChatInsert?(id: number, taken: boolean): Promise<unknown>;
};
const ipc = (): IpcApi => window.api;
/** For what is set up in a page that may have no api at all. */
const maybeIpc = (): IpcApi | undefined => window.api;
const isStop = (off: unknown): off is () => unknown => typeof off === 'function';
const unsubscribe = (off: unknown) => {
  if (isStop(off)) off();
};

type ChatInsertRequest = { id: number; sessionId: string; text: string; kind: ChatInsertKind };

/** The window of its own has no Chat: the main window is asked to take the text. */
const insertFromWindow = (sessionId: string, text: string, kind: ChatInsertKind): Promise<boolean> => ipc().insertInChat(sessionId, text, kind);

/** The main window's side of that: it has the drafts, and says whether it took the text. */
function answerChatInserts(): unknown {
  return maybeIpc()?.onChatInsertRequest?.(({ id, sessionId, text, kind }) => {
    void ipc().answerChatInsert?.(id, insertFromElsewhere(sessionId, text, kind));
  });
}

/** Newer docs were read: subscribed where the legacy view did, before the first catalog. */
function onCatalogUpdated(controller: CommandPaletteController): unknown {
  const api = maybeIpc();
  return api && api.onCommandCatalogUpdated
    ? api.onCommandCatalogUpdated((info) => {
        void controller.catalogUpdated(info);
      })
    : undefined;
}

/** The Commands shortcut from anywhere; for either window. */
function useGlobalHandlers(controller: CommandPaletteController) {
  React.useEffect(() => {
    const onKey = (event: KeyboardEvent & { _commandPaletteHandled?: boolean }) => {
      if (!controller.isPaletteKey(event) || event._commandPaletteHandled) return;
      event.preventDefault();
      event._commandPaletteHandled = true;
      controller.toggle();
    };
    // Added when the palette mounts at install, before the sidebar bridge: this window only, as before.
    return registerKeys({ id: 'command-palette', target: 'document', phase: 'bubble', windows: 'this', handler: (event) => onKey(event) });
  }, [controller]);
}

type WindowSession = { sessionId: string; runtime: string | null; type: string | null; title: string; cli: string | null; folder: string };

/** commands.html's query: the session the palette is for. */
export function commandsWindowSession(search: string): WindowSession | null {
  try {
    const query = new URLSearchParams(search);
    const sessionId = query.get('session');
    if (!sessionId) return null;
    return { sessionId, runtime: query.get('runtime') || null, type: query.get('type') || null, title: query.get('title') || '', cli: query.get('cli') || null, folder: query.get('folder') ?? '' };
  } catch {
    return null;
  }
}

type Followed = { attention: Set<string>; busy: Map<string, boolean> };

/** commands.html's host: the one session of its query, and its state as followed. */
function windowHost(win: WindowSession | null, { attention, busy }: Followed): PaletteHost {
  const isMac = maybeIpc()?.platform === 'darwin';
  const openSessions = new Map<string, TerminalEntry>();
  const sessionMap = new Map<string, Session>(
    win
      ? [
          [
            win.sessionId,
            {
              sessionId: win.sessionId,
              runtime: win.runtime || undefined,
              type: win.type || undefined,
              name: win.title,
              projectPath: win.folder,
            },
          ],
        ]
      : [],
  );
  return {
    inWindow: !!win,
    chatInsert: insertFromWindow,
    isMac: () => isMac,
    activeSessionId: () => (win ? win.sessionId : null),
    openSessions: () => openSessions,
    sessionMap: () => sessionMap,
    attention: () => attention,
    busy: () => busy,
  };
}

/** Follows the session, so that `changed` draws an open palette with its state. */
function followSession(win: WindowSession, { attention, busy }: Followed, changed: () => void): unknown[] {
  return [
    ipc().onCliBusyState?.((sessionId, isBusy) => {
      if (sessionId !== win.sessionId) return;
      busy.set(sessionId, !!isBusy);
      if (isBusy) attention.delete(sessionId);
      changed();
    }),
    ipc().onTerminalNotification?.((sessionId, _message, kind) => {
      if (sessionId !== win.sessionId) return;
      if (kind === 'attention') attention.add(sessionId);
      else if (kind === 'idle' || kind === 'answered') attention.delete(sessionId);
      if (kind === 'idle') busy.set(sessionId, false);
      changed();
    }),
  ];
}

/** commands.html: the palette for one session, opened at once and kept open. */
export function CommandsWindow(): React.ReactElement | null {
  const [controller, setController] = React.useState<CommandPaletteController | null>(null);
  React.useEffect(() => {
    const win = commandsWindowSession(location.search);
    const followed: Followed = { attention: new Set<string>(), busy: new Map<string, boolean>() };
    const made = new CommandPaletteController(windowHost(win, followed));
    document.body.classList.add('commands-window');
    if (win) document.title = win.title ? `Commands · ${win.title}` : 'Commands';
    const changed = () => {
      if (made.palette && made.palette.catalog) made.render();
    };
    const offs = maybeIpc() && win ? followSession(win, followed, changed) : [];
    offs.push(onCatalogUpdated(made));
    setController(made);
    let live = true;
    // A function of its own: in one called where it is written, `live` would be read as still true after the wait.
    const openFirst = async (): Promise<void> => {
      if (!win) {
        document.body.textContent = 'No session to show commands for.';
        return;
      }
      await made.loadClis();
      if (live) await made.open(win.cli ? { cli: win.cli } : {});
    };
    void openFirst();
    return () => {
      live = false;
      offs.forEach(unsubscribe);
      made.installers.dispose();
      made.close();
    };
  }, []);
  return controller ? <Hooked controller={controller} /> : null;
}

function Hooked({ controller }: Readonly<{ controller: CommandPaletteController }>) {
  useGlobalHandlers(controller);
  return <CommandPaletteView controller={controller} />;
}

type MainWindow = {
  initCommandCatalog?: () => Promise<void>;
  updateCommandCatalogButton?: () => void;
  sessionHasCommandCatalog?: (session: Session | null) => boolean;
  openCommandPalette?: (options?: { cli?: string; anchor?: HTMLElement | null }) => Promise<void>;
  closeCommandPalette?: () => void;
  toggleCommandPalette?: () => void;
  commandCatalogTarget?: () => ReturnType<CommandPaletteController['target']>;
  commandCatalogState?: (sessionId: string) => CatalogSessionState;
  focusCommandTerminal?: (sessionId: string) => void;
};

/** What the main window's palette gives its callers (commandsMain()), by the names the legacy scripts called. */
export type CommandsFunctions = Required<MainWindow>;

/**
 * The palette in the main window, set up on the page: the app's state for the
 * session in front (app/shell/state.ts), newer docs followed, and the functions
 * the app shell, the grid, the tiles, the overview, the terminal manager
 * and the prompt improver call (commandsMain()).
 */
let mainPalette: CommandPaletteController | null = null;
let mainFunctions: CommandsFunctions | null = null;

/** The main window's palette (setupCommandsMain's), or null before it is set up: the prompt improver asks it for the session in front. */
export function mainCommandPalette(): CommandPaletteController | null {
  return mainPalette;
}

/**
 * The main window's palette functions (under the old page
 * globals' names: initCommandCatalog, openCommandPalette...), or null before
 * setupCommandsMain ran (a page where those globals were missing).
 */
export function commandsMain(): CommandsFunctions | null {
  return mainFunctions;
}

/** The open palette of the main window (the old `commandPalette` page global), or undefined before it is set up. */
export function currentCommandPalette(): CommandPaletteController['palette'] | undefined {
  return mainPalette ? mainPalette.palette : undefined;
}

export function setupCommandsMain(): { controller: CommandPaletteController; dispose(): void } {
  const made = new CommandPaletteController({
    inWindow: false,
    isMac: () => platformIsMac(),
    activeSessionId: () => app.activeSessionId ?? null,
    openSessions: () => openSessions,
    sessionMap: () => sessionMap(),
    attention: () => attentionSessions,
    busy: () => sessionBusyState,
    chatInsert: insertIntoChat,
  });
  const fns: CommandsFunctions = {
    initCommandCatalog: () => made.initButton(() => made.toggle()),
    updateCommandCatalogButton: () => made.updateButton(),
    sessionHasCommandCatalog: (session) => made.hasCatalog(session),
    openCommandPalette: (options = {}) => made.open(options),
    closeCommandPalette: () => made.close(),
    toggleCommandPalette: () => made.toggle(),
    commandCatalogTarget: () => made.target(),
    commandCatalogState: (sessionId) => made.state(sessionId),
    focusCommandTerminal: (sessionId) => made.focusTerminal(sessionId),
  };
  const off = onCatalogUpdated(made);
  const offInserts = answerChatInserts();
  mainPalette = made;
  mainFunctions = fns;
  return {
    controller: made,
    dispose: () => {
      unsubscribe(off);
      unsubscribe(offInserts);
      made.installers.dispose();
      made.close();
      if (mainPalette === made) {
        mainPalette = null;
        mainFunctions = null;
      }
    },
  };
}

export { Hooked as CommandPaletteHooked };
