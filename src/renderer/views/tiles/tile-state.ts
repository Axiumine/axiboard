// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Session tab's layout state, the types of its panes and what every part of the tile view shares
// (tile-view.ts). It imports no module that imports the tile view.
import { splitIcon } from '../../ui/icons';
import { elementOf } from '../../ui/event-target';
import { present } from '../../../common/present';
import { openSessions, projectWindow, sessionMap } from '../../app/shell/state';
import type { TerminalEntry } from '../../terminal/terminal-manager';
import type { MenuEntry } from '../../ui/menu-model';
import type { SplitMenuItem, SplitSourceSession } from '../split/session-split';
import type { TileNode } from './tile-layout-model';
import type { TileMount } from './tile-tree';

/** What a pane's header and presses do (createTilePane). */
export interface TilePaneActions {
  split(id: string): unknown;
  splitMenu?(id: string): SplitMenuItem[] | null | undefined;
  maximize(id: string): unknown;
  remove(id: string): unknown;
  menu(id: string): MenuEntry[];
  focus(id: string, options: { focusTerminal?: boolean }): unknown;
  focused(id: string): boolean;
  files?: boolean;
}

/** A `.tile-pane` div, with the observer that fits its terminal. */
export type TilePaneElement = HTMLDivElement & { tileResize?: ResizeObserver };

/** What was on screen before an exit (onProcessExited reads it before the shell's ipc.ts deals with the event). */
export interface TileSeen {
  onScreen: boolean;
  focused: boolean;
  keys?: boolean;
}

/** The layout the Session tab shows (tileState, one for the page). */
export interface TileState {
  scope: string;
  mount: TileMount | null;
  layoutId: string | null;
  tree: TileNode | null;
  focusedId: string | null;
  zoomedId: string | null;
  panes: Map<string, TilePaneElement>;
  rekeys: Map<string, string>;
  dotsTimer: ReturnType<typeof setInterval> | 0;
  headerSplit: HTMLButtonElement | null;
  headerPopOut: HTMLButtonElement | null;
  headerMore: HTMLButtonElement | null;
}

// The app's open terminals and sessions (app/shell/state.ts), with the fields the panes read.
export const tileOpen = (): Map<string, TerminalEntry> => openSessions;

export const tileSessions = (): Map<string, SplitSourceSession> => sessionMap();

// A press or a key on a pane lands on an element of it.
export const pressedOn = (target: EventTarget | null): Element => present(elementOf(target), 'pressed element');

export const TILE_DOTS_MS = 2000; // the panes' dots and names follow the sessions at this pace

export const tileSvg = (size: number, paths: string): string => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`;

export const TILE_ICONS: Record<'split' | 'splitRight' | 'splitDown' | 'maximize' | 'remove' | 'more', (size?: number) => string> = {
  split: splitIcon,
  splitRight: (s = 12) => tileSvg(s, '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M12 4v16"/>'),
  splitDown: (s = 12) => tileSvg(s, '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 12h18"/>'),
  maximize: (s = 12) => tileSvg(s, '<path d="M15 3h6v6"/><path d="M9 21H3v-6"/><path d="M21 3l-7 7"/><path d="M3 21l7-7"/>'),
  remove: (s = 12) => tileSvg(s, '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>'),
  more: (s = 12) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>`,
};

export const tileState: TileState = {
  scope: 'main', // the store's scope this window's Session tab shows (a session's window: 'window:<id>')
  mount: null, // mountTileTree's handle for the layout in #terminals
  layoutId: null,
  tree: null, // the tree drawn
  focusedId: null,
  zoomedId: null, // the pane that fills the layout (Maximize)
  panes: new Map(), // session id -> its .tile-pane
  rekeys: new Map(), // an id that was re-keyed -> its new id, for launches that end after it
  dotsTimer: 0,
  headerSplit: null,
  headerPopOut: null,
  headerMore: null,
};

export const isTileId = (id: unknown): id is string => typeof id === 'string' && id !== '';

/** The id a session has now: a launch that ends after its re-key still finds it. */
export function tileCurrentId(id: string): string {
  for (let hops = 0; hops < 8 && tileState.rekeys.has(id); hops++) id = String(tileState.rekeys.get(id));
  return id;
}

export const TILE_KEY_DIRECTIONS: Partial<Record<string, string>> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };

/**
 * Whether this is a project window (the page's own PROJECT_WINDOW: the query
 * has projectWindow=<id>), a real window-mode check. project-window.js loads after
 * the islands bundle, so its constant may not be there yet when this is installed:
 * the same question is then put to the page's address, as project-window.js does.
 */
export function inProjectWindow(): boolean {
  if (projectWindow()) return true;
  try {
    return !!new URLSearchParams(location.search).get('projectWindow');
  } catch {
    return false;
  }
}
