// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The terminals the page holds: a session row, its terminal, and the shell's map of them.
import type { Terminal } from '@xterm/xterm';
import type { FitAddon } from '@xterm/addon-fit';
import type { SearchAddon } from '@xterm/addon-search';
import type { OtherCli } from '../../../shared/src/other-cli';
import { openSessions } from '../app/shell/state';

/** A session row, as the app shell keeps it (the fields the terminals read). */
export interface TerminalSession {
  sessionId: string;
  projectPath?: string;
  projectId?: string | null;
  trackId?: string | null;
  formerTrackName?: string | null;
  type?: string;
  archived?: number | boolean;
  modified?: string;
  created?: string;
  /** The CLI the user added that this terminal runs. */
  otherCli?: OtherCli;
  [key: string]: unknown;
}

/** A session's terminal: what createTerminalEntry makes and openSessions holds. */
export interface TerminalEntry {
  terminal: Terminal;
  element: HTMLElement;
  fitAddon: FitAddon;
  searchAddon: SearchAddon;
  openSearchBar(): void;
  closeSearchBar(): void;
  session: TerminalSession;
  closed: boolean;
  cwd?: string;
  shadow?: boolean;
  ptyTitle?: string;
  historySaveTimer?: ReturnType<typeof setTimeout> | null;
  historyRestored?: boolean;
  zoomOnScreen?: boolean;
  zoomQueued?: boolean;
  zoomChange?: number;
}

/** The shell's openSessions (app/shell/state.ts), with its entries typed. */
export const sessions = (): Map<string, TerminalEntry> => openSessions;
