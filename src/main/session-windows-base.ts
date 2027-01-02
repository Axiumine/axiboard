// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the parts of session-windows.ts share.

import type { BrowserWindow } from 'electron';
import type { OtherCli } from '../../shared/src/other-cli';

export const RETURNING = 'returning';

/** Channels that belong to one session (args[0] is its id): only its owner gets them. */
export const ROUTED_CHANNELS = ['terminal-data', 'mcp-open-diff', 'mcp-open-file', 'mcp-close-tab', 'mcp-close-all-diffs', 'mcp-diff-resolved'];

/** The other events a session window lives on. */
export const SESSION_WINDOW_EVENTS = [
  'projects-changed',
  'harnesses-changed',
  'global-settings-changed',
  'session-detected',
  'session-forked',
  'process-exited',
  'cli-busy-state',
  'cli-subagent-state',
  'terminal-notification',
  'command-catalog-updated',
  'installers-changed',
  'file-changed',
  'session-owner-changed',
  'session-context',
  'session-quiet',
  'session-awaiting',
  'handoffs-changed',
  'session-changes-changed',
  'session-pull-requests-changed',
  'sessions-later-changed',
  'prompt-improver-settings-changed',
  'confirmations-changed',
  'agent-profiles-changed',
];

export const SESSION_WINDOW_SPEC = { title: 'Session', width: 1000, height: 700, minWidth: 420, minHeight: 280, onTop: false };

/** A live session as far as the windows need it (main.js owns the full shape). */
export interface WindowedSession {
  /** null or missing: the main window; a webContents id: a session window; RETURNING: on its way back. */
  owner?: number | typeof RETURNING | null;
  realSessionId?: string;
  outputBuffer: string[];
  altScreen?: boolean;
  isPlainTerminal?: boolean;
  otherCli?: OtherCli;
  projectPath?: string;
  runtime?: string;
  exited?: boolean;
}

/** The window of a session window's page, and what it was opened for. */
export interface SessionWindowEntry {
  win: BrowserWindow;
  sessionId: string;
  adopted: boolean;
  /** The name its panes' layout is kept under (`window:<scope>`): the session it was first opened for, also after a restart. */
  scope: string;
  /** Of a window opened again: the sessions its page, still loading, has not asked for yet. */
  awaits: Set<WindowedSession>;
}

/** webContents id → the session window. */
export type SessionWindowList = Map<number, SessionWindowEntry>;

export interface WindowBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A window of the last run as it opens again: its sessions that still run, the first one to be shown. */
export interface KeptWindow {
  scope?: string;
  sessionIds?: string[];
  bounds?: object;
}

export interface SessionWindowsDeps {
  createPageWindow: (kind: string, spec: typeof SESSION_WINDOW_SPEC, options: { bounds: WindowBounds; inactive: boolean }) => BrowserWindow;
  getMainWindow: () => BrowserWindow | null | undefined;
  activeSessions: Map<string, WindowedSession>;
  sessionNotices: {
    clientClosed(client: string): void;
    setViewing(client: string, sessionId: string | null | undefined): boolean;
  };
  emit: (channel: string, ...args: unknown[]) => void;
  bringForward: (win: BrowserWindow) => void;
  changed: () => void;
  quitting: () => boolean;
  log: { error(message: string): void };
}

export const live = (win: BrowserWindow | null | undefined): win is BrowserWindow => !!win && !win.isDestroyed() && !win.webContents.isDestroyed();

// sessionNotices keeps what each client has on screen; a window is one.
export const client = (wcId: number): string => `session-window:${wcId}`;
