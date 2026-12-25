// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What was dictated, put in a session: in its Chat when that is open, else at
// the prompt in its terminal. It is one line, so that nothing in it sends the
// prompt, and it is never put in a session that waits for the user, where it
// would be an answer: that is asked at the moment of writing, not when the
// microphone was opened.
import { asOneLine } from '../../common/one-line';
import { asksUser } from '../session-quiet';
import type { QuietSession } from '../session-quiet';

/** A session as far as this reads it. */
export type SessionToWriteIn = Pick<QuietSession, 'exited' | '_titleAttention' | '_needsAttention' | '_confirming'> & { cliHarness?: string };

/** What the terminal's page is asked to do (prompt-improver-windows.ts). */
interface TerminalRequest { how: 'dictate' | 'shows-menu'; sessionId: string; cli: string; text: string; readText: string; readConfident: boolean }

export interface InSessionDeps {
  session: (sessionId: string) => SessionToWriteIn | undefined;
  /** The Chat of the session takes the text, or is not there. */
  inChat: (sessionId: string, text: string) => Promise<boolean>;
  inTerminal: (request: TerminalRequest) => Promise<{ ok: boolean; error?: string }>;
}

/** What tells whether there is a menu. */
export interface LookDeps extends Pick<InSessionDeps, 'session'> { inTerminal: (request: TerminalRequest) => Promise<{ ok?: boolean }> }

export type PutDone = { ok: true } | { ok: false; error: string };

const refused = (error: string): PutDone => ({ ok: false, error });

function whyNot(session: SessionToWriteIn | undefined): string | null {
  if (!session || session.exited) return 'The session is not running.';
  return asksUser(session) ? 'The session waits for your answer: what you said was not put in it.' : null;
}

export async function putInSession(deps: InSessionDeps, sessionId: string, said: string): Promise<PutDone> {
  const text = asOneLine(said);
  if (text === '') return refused('There is nothing to write.');
  const before = whyNot(deps.session(sessionId));
  if (before !== null) return refused(before);
  if (await deps.inChat(sessionId, text)) return { ok: true };
  // The Chat had its time to answer: the session may wait for the user now.
  const session = deps.session(sessionId);
  const now = whyNot(session);
  if (now !== null) return refused(now);
  const { ok, error } = await deps.inTerminal({ how: 'dictate', sessionId, cli: session?.cliHarness ?? 'claude', text, readText: '', readConfident: false });
  return ok ? { ok: true } : refused(error ?? 'The terminal did not take it.');
}

/**
 * Whether the terminal of a session shows a menu where its prompt goes, which would take a message as its answer: the
 * session's state does not tell. No for one that no window shows, as nobody can say.
 */
export async function showsMenu({ session, inTerminal }: LookDeps, sessionId: string): Promise<boolean> {
  const cli = session(sessionId)?.cliHarness ?? 'claude';
  // OpenCode gets a message through its service, not at its prompt.
  if (cli === 'opencode') return false;
  const { ok } = await inTerminal({ how: 'shows-menu', sessionId, cli, text: '', readText: '', readConfident: false });
  return ok === true;
}
