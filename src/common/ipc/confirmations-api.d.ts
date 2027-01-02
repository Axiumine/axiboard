// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni

/** One thing of what a question is about: a name, a path, a command. It may hold several lines. */
export interface ConfirmationDetail {
  label: string;
  value: string;
  /** Only for who is at the computer: no phone gets it. */
  here?: true;
}

/** How a question may be answered: where a spoken yes counts as one, a click does too. */
export type Answers = 'voice-or-click' | 'click';

/** A question that waits for the user's yes or no. */
export interface Confirmation {
  id: string;
  /** The session that asks, and its name. */
  sessionId: string;
  from: string;
  /** The name of the app outside Axiboard that asks, or of the voice: there is then no session, and `sessionId` is of no use to open one. */
  client?: string;
  /** The project that app asks about, when there is one. */
  projectId?: string;
  tool: string;
  title: string;
  details: ConfirmationDetail[];
  askedAt: number;
  /** After this it counts as a no. */
  expiresAt: number;
  /** Left out, a click. */
  answers?: Answers;
  /** 'computer': no paired phone hears of it. 'signed': one that may sign for the screen does, in a list of its own. Left out, every device does. */
  where?: 'computer' | 'signed';
}

/** The part of window.api for the questions of sessions (src/main/ipc/confirmations.ts). */
export interface ConfirmationsApi {
  getConfirmations(): Promise<Confirmation[]>;
  /** `ok` is false when the question is not open any more. */
  answerConfirmation(id: string, yes: boolean): Promise<{ ok: boolean }>;
  /** This window shows all of a question, seen to its end and with nothing over it, or does not any more. Said again and again while it does: only then may a spoken yes answer it. */
  confirmationInSight(id: string, isInSight: boolean): Promise<void>;
  onConfirmationsChanged: (callback: (open: Confirmation[]) => void) => () => void;
}
