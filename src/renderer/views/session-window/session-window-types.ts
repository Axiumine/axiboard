// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a session window (session-window.ts) and the main window's side of it (host.ts) read of a session and its
// terminal.
import type { Terminal } from '@xterm/xterm';
import type { TerminalEntry } from '../../terminal/terminal-manager';

export interface WindowSession {
  sessionId: string;
  [key: string]: unknown;
}

/** An openSessions entry, the fields session-window.ts reads and sets. */
export interface ReplayEntry {
  session?: WindowSession;
  terminal: {
    options: { disableStdin?: boolean };
    write(data: string, callback?: () => void): void;
  };
  element?: HTMLElement;
  closed?: boolean;
  shadow?: boolean;
  replaying?: boolean;
  replayTimer?: ReturnType<typeof setTimeout> | 0;
}

export interface Relay {
  id: string | null;
  token?: string | null;
  timer: ReturnType<typeof setTimeout> | 0;
  settle: (value: string | null) => void;
}

export interface OpenResult {
  ok?: boolean;
  reattached?: boolean;
  error?: string;
}
/** openRawTerminalSession as this window wraps it, whatever session and answer the real one takes and gives. */
export type OpenRaw<S, R> = (session: S, options?: { show?: boolean }) => R;

export interface HostSession {
  sessionId: string;
  archived?: number | boolean;
  type?: string;
  projectPath?: string;
  projectId?: string | null;
  trackId?: string | null;
  [key: string]: unknown;
}

interface Disposable {
  dispose?: () => void;
}

/** An openSessions entry, the fields host.ts reads and sets. */
export interface HostEntry extends ReplayEntry {
  session: HostSession;
  element: HTMLElement;
  fitAddon: TerminalEntry['fitAddon'];
  terminal: ReplayEntry['terminal'] & {
    reset(): void;
    cols: number;
    rows: number;
    resize(cols: number, rows: number): void;
    onResize?: (listener: () => void) => Disposable | undefined;
  } & Partial<Pick<Terminal, 'textarea'>>;
  popOutPlaceholder?: HTMLElement | null;
  popOutFocusGuard?: () => void;
  unfitted?: boolean;
  reattaching?: boolean;
}

export interface MenuItem {
  label: string;
  icon?: string;
  onClick: () => unknown;
}
