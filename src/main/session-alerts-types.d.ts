// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What session-alerts.ts says, holds and is given.

export interface SessionAlert {
  sessionId: string;
  kind: 'attention' | 'finished';
  body: string;
  diffId?: string;
  title?: string;
  at?: number;
  /** A session that works and went quiet (session-quiet.ts) or is back from Later, not one that asks: how it is said without any words of its own. */
  quiet?: string;
}

/** An alert as it is said: with the session's name, and when. */
export type SaidAlert = SessionAlert & { title: string; at: number };

export type Timer = ReturnType<typeof setTimeout>;

export interface SessionAlertsDeps {
  emit: (channel: string, ...args: unknown[]) => void;
  titleOf: (sessionId: string) => string | null | undefined;
  isLooking: (sessionId: string) => boolean;
  onPhone: (sessionId: string) => boolean;
  show: (alert: SaidAlert) => void;
  close: (sessionId: string) => void;
  wanted?: (kind: SessionAlert['kind']) => boolean;
  record?: (alert: SaidAlert) => void;
  seen?: (sessionId: string) => void;
  unreadSessions?: () => string[];
  /** Whether the agent's words go there (Settings); elsewhere the fixed sentence. */
  quotes?: (where: 'computer' | 'phone') => boolean;
  /** What the agent said at the end of the turn that began at `since`; '' when it cannot be read. */
  lastSaid?: (sessionId: string, since: number) => Promise<string>;
  /** The words of an alert already said came late: the centre takes them, without a second alert. */
  reword?: (alert: SaidAlert) => void;
  /** The CLI's own title for the session, which its notices start with. */
  cliTitleOf?: (sessionId: string) => string | null | undefined;
  now?: () => number;
  setTimer?: (callback: () => void, ms: number) => Timer;
  clearTimer?: (timer: Timer) => void;
}

/** What the window marks (session-notices.js). */
export interface NoticeMarks {
  ready?: Iterable<string>;
  attention?: Iterable<string>;
}

export interface AlertState {
  busy: boolean;
  /** Its CLI has ended. */
  over: boolean;
  said: boolean;
  /** It waits for something else than the user (session-awaiting.ts): its turn's end is held until it does not. */
  isAwaiting?: boolean;
  isHeld?: boolean;
  /** The user wrote to it meanwhile: the end of its answer is told, and it goes on awaiting. */
  isAnswering?: boolean;
  /** When the CLI last began to work: what it says from then on is this turn's. */
  since?: number;
  pending: { alert: SessionAlert; timer: Timer } | null;
  alert: SaidAlert | null;
}

/** What the router below tells: each with the session's id first. */
export interface AlertEvents {
  busyChanged: (id: string, busy: boolean) => void;
  attention: (id: string, body: string, diffId?: string) => void;
  finished: (id: string) => void;
  words: (id: string, text: string) => void;
  answered: (id: string) => void;
  diffGone: (id: string, diffId?: string) => void;
  exited: (id: string) => void;
  awaitingChanged: (id: string, isAwaiting: boolean, isAnswering: boolean) => void;
  rekey: (id: string, newId: unknown) => void;
}
