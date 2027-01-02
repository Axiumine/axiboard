// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is at the prompt of a session, and what is typed there, where no window has its terminal: Axiboard Server. The
// desktop asks the page that has it (prompt-improver-windows.ts, renderer/views/prompt-improver/PromptImproverMain.tsx).
// Here what the session's terminal was written is drawn on a screen of its size (screenRows, local-client.ts), and read
// in the same way (hides-prompt.ts), with the same answers. Nothing of a screen, and nothing that is typed, goes to a
// log or to the disk.
import { readTuiPrompt, typeKeys, type ReadResult } from '../../../shared/src/tui-prompt-reader';
import type { SessionToWriteIn, TerminalRequest } from '../listening/in-session';
import type { ScreenRows } from '../local-client';
import { asksUser } from '../session-quiet';
import { replayOf, type ReplayedSession } from '../terminal-fanout';
import { writePty } from './pty-guard';
import { USUAL_SIZE } from './terminal-io';

/** A session as far as this reads and writes it. */
type ScreenlessSession = SessionToWriteIn & ReplayedSession & { runtime?: string | null; realSessionId?: string; replayCut?: boolean; pty: { write(data: string): void; cols?: number; rows?: number } };

export interface ScreenlessDeps {
  sessionOf: (sessionId: string) => ScreenlessSession | undefined;
  /** Null when nobody gave it: then no screen is read, and nothing is typed in a CLI. */
  screenRows: () => ScreenRows | null;
  delivery: { onUserInput(sessionId: string, data: string): void };
}

type Done = { ok: boolean; error?: string };

/** 'none': something else is in the place of the prompt. 'unread': there is no screen, or not all of it, so nobody knows. */
type AtPrompt = 'empty' | 'draft' | 'none' | 'unread';

const refused = (error: string): Done => ({ ok: false, error });

/**
 * What the reader made of the screen. A CLI that paints only what changes does not draw its box again: where the start of
 * what it wrote is gone (`isCut`), a box that is not there may be only one that was not drawn.
 */
function foundIn({ text, confident }: ReadResult, isCut = false): AtPrompt {
  if (text !== '') return 'draft';
  if (confident) return 'empty';
  return isCut ? 'unread' : 'none';
}

async function atPrompt(draw: ScreenRows | null, session: ScreenlessSession, cli: string): Promise<AtPrompt> {
  if (!draw) return 'unread';
  const { cols = USUAL_SIZE.cols, rows: lines = USUAL_SIZE.rows } = session.pty;
  // A screen that could not be drawn is one that was not read.
  const rows = await draw(replayOf(session), cols, lines).catch(() => []);
  if (rows.length === 0) return 'unread';
  // The session's own CLI: who asks may not know it.
  return foundIn(readTuiPrompt(rows, session.runtime ?? cli), session.replayCut);
}

/** Ok only when the prompt is there and empty, else what is there. */
async function lookAt({ sessionOf, screenRows }: ScreenlessDeps, { sessionId, cli }: TerminalRequest): Promise<Done> {
  const session = sessionOf(sessionId);
  const there = !session || session.exited ? 'unread' : await atPrompt(screenRows(), session, cli);
  return there === 'empty' ? { ok: true } : refused(there);
}

/** Why nothing may be dictated there now, as it could be an answer; null when it may. */
function whyNotDictated(session: ScreenlessSession, there: AtPrompt): string | null {
  if (session.exited) return 'The session is not running.';
  if (asksUser(session)) return 'The CLI is waiting for your answer.';
  if (there === 'none') return 'The terminal shows a menu, not its prompt.';
  return there === 'unread' ? 'The terminal could not be read, so nothing was put there.' : null;
}

/** Types the sentence where the cursor is, never with Enter. */
async function dictate({ sessionOf, screenRows, delivery }: ScreenlessDeps, { sessionId, cli, text }: TerminalRequest): Promise<Done> {
  const session = sessionOf(sessionId);
  if (!session) return refused('The session is not running.');
  const keys = typeKeys(text.trim());
  if (!keys) return refused('There is nothing to put in the session.');
  // A plain terminal has no box that could be missing.
  const there = session.isPlainTerminal ? 'empty' : await atPrompt(screenRows(), session, cli);
  // Asked after the screen was read, and nothing runs between this and the write: the session may have begun to ask.
  const why = whyNotDictated(session, there);
  if (why) return refused(why);
  // The next sentence goes after it.
  const typed = `${keys} `;
  if (!writePty(session, typed)) return refused('The terminal did not take it.');
  delivery.onUserInput(session.realSessionId || sessionId, typed);
  return { ok: true };
}

/** What stands for the terminal's page where there is none. */
export function screenlessPrompt(deps: ScreenlessDeps): (request: TerminalRequest) => Promise<Done> {
  return (request) => (request.how === 'look' ? lookAt(deps, request) : dictate(deps, request));
}
