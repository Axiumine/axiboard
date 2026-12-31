// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Improve prompt window in the main window: the button after Commands in
// the terminal header (and in each grid card), Mod+Shift+P, the overlay over
// the page, the prompt read from the session's terminal (tui-prompt-reader.js),
// Replace and Insert typed into it, and the apply requests of a window of its
// own. Same behaviour as prompt-improver-view.js in index.html: its golden
// (testing/golden/r2/__goldens__/prompt-improver-main.json) pins it.
import * as React from 'react';
import { maybe } from '../../../common/maybe';
import { reasonOf, textOr } from '../../../common/unknown-values';
import { PromptImproverController, improverModel } from './controller';
import { ImproverDialog } from './PromptImprover';
import { mainCommandPalette } from '../commands/CommandPalette';
import type { ApplyRequest, Dialog, ImproverHost, Read } from './controller';
import { atPrompt, hidesPrompt } from './hides-prompt';
import * as TuiPromptReader from './tui-prompt-reader';
import type { Xterm } from './tui-prompt-reader';
import { app, openSessions, sessionMap } from '../../app/shell/state';
import { followKeys, isShortcut } from '../../app/shortcuts/bindings';
import { platformIsMac, showSession } from '../../terminal/terminal-manager';
import { ICONS } from '../../ui/icons';
import { cleanDisplayName } from '../../ui/utils';
import { registerKeys } from '../../app/keymap/keymap';
import { OverlayPortal } from '../../ui/overlay-target';

const PROMPT_IMPROVER_TYPE_AFTER_MS = 60;

type Session = { sessionId?: string; runtime?: string | undefined; type?: string | undefined; name?: string | null; aiTitle?: string | null; summary?: string | null; projectPath?: string };
type Terminal = Partial<Xterm> & { cols?: number; focus?: () => void };
type Entry = { session?: Session; terminal?: Terminal; shadow?: boolean; closed?: boolean };

/** What the main window gives: the shell's state and the Commands palette's functions, read when called. */
type MainGlobals = {
  isMac: boolean;
  activeSessionId: string | null | undefined;
  openSessions: Map<string, Entry>;
  sessionMap: Map<string, Session>;
  activePtyIds?: Set<string>;
  showSession?: (id: string) => void;
  cleanDisplayName: (name: string) => string;
  commandCatalogTarget(): { sessionId: string; session: Session; entry: Entry | null } | null;
  commandCatalogState(sessionId: string): string;
  focusCommandTerminal(sessionId: string): void;
  ICONS: { sparkle(size: number): string };
  TuiPromptReader: typeof TuiPromptReader;
};
/** What the improver asks the main window's Commands palette, and showSession (a seam the tests point at stubs). */
export const paletteCalls: Required<Pick<MainGlobals, 'commandCatalogTarget' | 'commandCatalogState' | 'focusCommandTerminal' | 'showSession'>> = {
  // Through the chain of its wrappers (terminal-manager.ts: a project or a session window wraps it).
  showSession: (id) => showSession(id),
  commandCatalogTarget: () => mainCommandPalette()?.target() ?? null,
  commandCatalogState: (sessionId) => mainCommandPalette()?.state(sessionId) ?? 'idle',
  focusCommandTerminal: (sessionId) => {
    mainCommandPalette()?.focusTerminal(sessionId);
  },
};

const g = (): MainGlobals => ({
  isMac: platformIsMac(),
  activeSessionId: app.activeSessionId,
  openSessions,
  sessionMap: sessionMap(),
  activePtyIds: app.activePtyIds,
  // Looked up when called: a project window or a session window replaces it at DOMContentLoaded.
  showSession: (id) => paletteCalls.showSession(id),
  cleanDisplayName: (name) => cleanDisplayName(name),
  commandCatalogTarget: () => paletteCalls.commandCatalogTarget(),
  commandCatalogState: (sessionId) => paletteCalls.commandCatalogState(sessionId),
  focusCommandTerminal: (sessionId) => paletteCalls.focusCommandTerminal(sessionId),
  ICONS,
  TuiPromptReader,
});

type MainApi = {
  getPromptImproverSettings(): Promise<{ settings?: PromptImproverController['settings'] } | null>;
  onPromptImproverSettingsChanged?: (listener: (settings: PromptImproverController['settings']) => void) => unknown;
  onPromptImproverApplyRequest?: (listener: (request: (ApplyRequest & { id?: string }) | null) => void) => unknown;
  promptImproverApplied(id: string | undefined, result: { ok: boolean; error?: string }): void;
  sendInput(sessionId: string, text: string): void;
};
const api = (): MainApi => window.api;

/**
 * What the CLI's box holds now. A session in a window of its own has only a
 * shadow here: it is not read, so Replace cannot act on an old prompt.
 */
export function readSessionPrompt(entry: Entry | null, cli: string): Read {
  if (!entry || !entry.terminal) return { text: '', confident: false, reason: 'The terminal is not open.' };
  if (entry.shadow) return { text: '', confident: false, reason: 'The session is in a window of its own: improve its prompt there.' };
  const reader = g().TuiPromptReader;
  const rows = reader.rowsFromXterm(entry.terminal, 60);
  return reader.readTuiPrompt(rows, cli, { cols: entry.terminal.cols });
}

/** How a session is named in the window: its title, and its CLI and folder. */
export function sessionLabel(session: Session | null): { title: string; folder: string } {
  const raw = (session && (session.name || session.aiTitle || session.summary)) || 'New session';
  const title = g().cleanDisplayName(raw) || raw;
  const folder = textOr(session && session.projectPath)
    .split(/[\\/]+/)
    .filter(Boolean)
    .slice(-2)
    .join('/');
  return { title, folder };
}

/** Why nothing may be dictated there now, as it could be an answer; null when it may. A plain terminal has no menu of a CLI. */
function whyNotDictated(entry: Entry, cli: string, state: string | null | undefined): string | null {
  if (state === 'attention') return 'The CLI is waiting for your answer.';
  if (hidesPrompt(entry, cli)) return 'The terminal shows a menu, not its prompt.';
  return entry.session?.type !== 'terminal' && atPrompt(entry, cli) === 'unread' ? 'The terminal could not be read, so nothing was put there.' : null;
}

type Applied = { ok: boolean; error?: string };

/** What the box was read to hold, which the improved prompt goes over. */
type WasRead = Pick<ApplyRequest, 'cli'> & { text: string; confident: boolean };

/** Why the box may not be cleared and typed over now; null when it may. */
function whyNotReplaced(state: string, entry: Entry | null, was: WasRead): string | null {
  if (state === 'attention') return 'The CLI is waiting for your answer.';
  if (state === 'busy') return 'The CLI is working: wait for the turn to end, or insert it.';
  if (!was.confident) return "The terminal's prompt could not be read for sure: insert or copy it.";
  const now = readSessionPrompt(entry, was.cli);
  if (!now.confident || now.text !== was.text) return "The terminal's prompt changed since it was read: insert or copy it.";
  return null;
}

/** `look`: ok only when the prompt is there and empty, else what is there. */
function lookAt(entry: Entry | undefined, cli: string): Applied {
  const there = entry?.closed ? 'unread' : atPrompt(entry, cli);
  return there === 'empty' ? { ok: true } : { ok: false, error: there };
}

/** Types a dictated sentence where the cursor is, never where it would answer something; the page stays as it is. */
function dictateInto(entry: Entry, { sessionId, cli }: ApplyRequest, keys: string, globals: MainGlobals): Applied {
  const why = whyNotDictated(entry, cli, globals.commandCatalogState(sessionId));
  if (why) return { ok: false, error: why };
  // The next sentence goes after it.
  api().sendInput(sessionId, `${keys} `);
  return { ok: true };
}

/** Shows the session that was typed into and gives its terminal the keyboard: done. */
function shownIn(globals: MainGlobals, sessionId: string): Applied {
  if (globals.activeSessionId !== undefined && globals.activeSessionId !== sessionId && typeof globals.showSession === 'function') globals.showSession(sessionId);
  globals.focusCommandTerminal(sessionId);
  return { ok: true };
}

/** Clears the box and types the keys, only while the session is idle and its box still holds what was read. */
function replaceIn(entry: Entry, { sessionId, cli, readText, readConfident }: ApplyRequest, keys: string, globals: MainGlobals): Applied {
  const why = whyNotReplaced(globals.commandCatalogState(sessionId), entry, { cli, text: readText, confident: readConfident });
  if (why) return { ok: false, error: why };
  if (readText) {
    api().sendInput(sessionId, globals.TuiPromptReader.clearKeys(readText));
    setTimeout(() => api().sendInput(sessionId, keys), PROMPT_IMPROVER_TYPE_AFTER_MS);
  } else {
    api().sendInput(sessionId, keys);
  }
  return shownIn(globals, sessionId);
}

/**
 * Puts `text` into the session's terminal: `insert` types it where the cursor
 * is, `replace` clears the box first, only while the session is idle and its
 * box still holds `readText`. Then the session is shown. `dictate` types it
 * too, but never where it would answer something, and leaves the page as it is.
 * `look` types nothing: it is ok only when the prompt is there and empty, and else `error` is what is there.
 */
export function applyToSession(request: ApplyRequest): Applied {
  const { sessionId, cli, how, text } = request;
  const globals = g();
  const entry = globals.openSessions.get(sessionId);
  if (how === 'look') return lookAt(entry, cli);
  if (!entry || entry.closed || (globals.activePtyIds !== undefined && !globals.activePtyIds.has(sessionId))) {
    return { ok: false, error: "The session's terminal is not open in the main window." };
  }
  const keys = globals.TuiPromptReader.typeKeys(textOr(text).trim());
  if (!keys) return { ok: false, error: 'There is nothing to put in the session.' };
  if (how === 'dictate') return dictateInto(entry, request, keys, globals);
  if (how === 'replace') return replaceIn(entry, request, keys, globals);
  api().sendInput(sessionId, keys);
  return shownIn(globals, sessionId);
}

/** A request that says nothing (a window that sent none): no session's, so it is answered as one that is not open. */
const NO_REQUEST: ApplyRequest = { sessionId: '', cli: '', how: '', readText: '', readConfident: false, text: '' };

/** The main window's half of the controller. */
function mainHost(controller: () => PromptImproverController): ImproverHost {
  return {
    replaceBlocker: (d: Dialog) => whyNotReplaced(g().commandCatalogState(controller().sessionId(d)), d.entry, { cli: d.cli, text: d.read.text, confident: d.read.confident }),
    apply: (request) => applyToSession(request),
    closed: (d, focus) => {
      if (focus) g().focusCommandTerminal(d.sessionId);
    },
  };
}

/** The overlay and its dialog, while one is open: a new one each time, as the legacy view made. */
function Overlay({ controller }: Readonly<{ controller: PromptImproverController }>) {
  const snap = React.useSyncExternalStore(controller.subscribe, controller.getSnapshot);
  if (!snap.dialog) return null;
  // The dialog opens in this page's body and brings the main window forward when the user is in the sidebar's (ui/overlay-target.ts).
  return (
    <OverlayPortal kind="dialog">
      <OverlayBody controller={controller} />
    </OverlayPortal>
  );
}

function OverlayBody({ controller }: Readonly<{ controller: PromptImproverController }>) {
  const [el, setEl] = React.useState<HTMLDivElement | null>(null);
  return (
    <div className="add-project-overlay gg-dialog-overlay" data-react-owned="">
      <div ref={setEl}>{el ? <ImproverDialog controller={controller} el={el} /> : null}</div>
    </div>
  );
}

type Published = {
  initPromptImprover?: () => Promise<void>;
  updatePromptImproverButton?: () => void;
  openPromptImprover?: (options?: { anchor?: Element | null }) => void;
  sessionCanImprove?: (session: Session | null | undefined) => boolean;
};

export type ImproverFunctions = Required<Published>;

let mainImprover: ImproverFunctions | null = null;

/**
 * The main window's improver functions (the ones published under the old page
 * globals' names: initPromptImprover, openPromptImprover, sessionCanImprove...),
 * or null before setupPromptImproverMain ran.
 */
export function improverMain(): ImproverFunctions | null {
  return mainImprover;
}

function canImprove(made: PromptImproverController, session: Session | null | undefined): boolean {
  if (!session || session.type === 'terminal') return false;
  if (!made.settings || !made.settings.enabled) return false;
  return (improverModel().CLIS as readonly string[]).includes(session.runtime || 'claude');
}

/** Shows the buttons (the header's and each grid card's) where the improver is for the session. */
function updateButtons(made: PromptImproverController, button: HTMLButtonElement | null): void {
  if (button) {
    const target = g().commandCatalogTarget();
    button.style.display = target && canImprove(made, target.session) ? '' : 'none';
  }
  for (const btn of document.querySelectorAll<HTMLElement>('.grid-card-improve-btn')) {
    const id = btn.dataset.sessionId || '';
    const session = g().sessionMap.get(id) || (g().openSessions.get(id) || {}).session;
    btn.style.display = canImprove(made, session) ? '' : 'none';
  }
}

/** Opens the window on the prompt of the session in front. */
function openImprover(made: PromptImproverController): void {
  if (made.dialog) return;
  const target = g().commandCatalogTarget();
  if (!target || !canImprove(made, target.session)) return;
  const cli = target.session.runtime || 'claude';
  const read = readSessionPrompt(target.entry, cli);
  const { title, folder } = sessionLabel(target.session);
  made.show(made.newDialog({ sessionId: target.sessionId, cli, title, folder, read, original: read.text }, { entry: target.entry }));
}

/** A subscription's way out, where the preload gave one. */
const isOff = (off: unknown): off is () => void => typeof off === 'function';

/** Follows the settings, and applies what a window of its own asks; what unsubscribes. */
function followMain(made: PromptImproverController, update: () => void): unknown[] {
  const offs: unknown[] = [];
  offs.push(
    maybe(api())?.onPromptImproverSettingsChanged?.((settings) => {
      made.settings = settings;
      update();
    }),
  );
  offs.push(
    maybe(api())?.onPromptImproverApplyRequest?.((request) => {
      let result: { ok: boolean; error?: string };
      try {
        result = applyToSession(request || NO_REQUEST);
      } catch (err) {
        result = { ok: false, error: reasonOf(err) };
      }
      api().promptImproverApplied(request ? request.id : undefined, result);
    }),
  );
  return offs;
}

/** Mod+Shift+P; what stops listening to it. */
function registerImproveKey(made: PromptImproverController, open: () => void): () => void {
  const onKey = (event: KeyboardEvent & { _promptImproverHandled?: boolean }) => {
    if (!isShortcut('improve-prompt', event) || event._promptImproverHandled) return;
    event.preventDefault();
    event._promptImproverHandled = true;
    if (made.dialog) made.close();
    else open();
  };
  // Set up with the island at install, before the sidebar bridge: this window only, as before.
  return registerKeys({ id: 'prompt-improver', target: 'document', phase: 'bubble', windows: 'this', handler: (event) => onKey(event) });
}

/** The button after Commands in the terminal header, hidden until the settings are read. */
function improveButton(open: () => void): HTMLButtonElement {
  const button = document.createElement('button');
  button.id = 'prompt-improver-btn';
  button.type = 'button';
  followKeys('improve-prompt', (keys) => {
    button.title = `Improve prompt${keys}`;
  });
  button.setAttribute('aria-label', 'Improve prompt');
  button.setAttribute('aria-haspopup', 'dialog');
  // eslint-disable-next-line no-unsanitized/property -- the app's own icon (ui/icons), a fixed SVG with no text from outside
  button.innerHTML = g().ICONS.sparkle(16);
  button.style.display = 'none';
  button.addEventListener('click', () => open());
  return button;
}

function placeInHeader(controls: HTMLElement, button: HTMLButtonElement): void {
  const commands = document.getElementById('command-catalog-btn');
  const before = (commands && commands.nextSibling) || document.getElementById('project-files-btn') || document.getElementById('terminal-stop-btn');
  controls.insertBefore(button, before || null);
}

/**
 * The improver in the main window, set up on the page: its controller, the
 * settings and apply-request subscriptions, Mod+Shift+P, and the functions
 * the app shell, the terminal manager, the grid, the tiles and
 * the overview call (improverMain()).
 */
export function setupPromptImproverMain(): { controller: PromptImproverController; dispose(): void } {
  // The host asks for the controller only once it is made.
  const made: PromptImproverController = new PromptImproverController(mainHost(() => made));
  let button: HTMLButtonElement | null = null;

  const update = () => updateButtons(made, button);
  const open = () => openImprover(made);
  const offs = followMain(made, update);
  const stopKey = registerImproveKey(made, open);

  const initPromptImprover = async () => {
    const controls = document.getElementById('terminal-header-controls');
    if (!controls || button) return;
    button = improveButton(open);
    placeInHeader(controls, button);
    try {
      const info = await api().getPromptImproverSettings();
      made.settings = (info && info.settings) || null;
    } catch {
      made.settings = null;
    }
    update();
  };
  const fns: ImproverFunctions = {
    initPromptImprover,
    updatePromptImproverButton: update,
    openPromptImprover: () => open(),
    sessionCanImprove: (session) => canImprove(made, session),
  };
  mainImprover = fns;
  return {
    controller: made,
    dispose: () => {
      offs.filter(isOff).forEach((off) => off());
      stopKey();
      made.close({ focus: false });
      if (mainImprover === fns) mainImprover = null;
    },
  };
}

/** The overlay of a controller set up with setupPromptImproverMain. */
export { Overlay as PromptImproverOverlay };
