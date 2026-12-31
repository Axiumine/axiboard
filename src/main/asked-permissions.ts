// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a session of Claude Code asks a permission for, and the answer given outside its terminal: in the list of what
// needs the user, above the composer of the chat, on a paired phone. The prompt stays the CLI's: a yes is its first
// choice and a no is Escape, typed into its terminal. Before a key is typed the request is read again, and it must be the
// one the user saw: a key that comes late would answer the next one.
import { ALLOW_KEY, askedCall, DENY_KEY, type PermissionCall } from '../../shared/src/permission-call';
import type { IpcMainLike } from './ipc/handler-types';
import { askedKindOf } from './overview/asked-kind';
import type { TranscriptRow } from './transcript-ops';
import type { TranscriptReads } from './transcript-reads';

interface AskingSession {
  exited?: boolean;
  runtime?: string | null;
  _needsAttention?: boolean;
  _cliTitle?: string | null;
}

export interface AskedPermissionsDeps {
  sessions: {
    live: (sessionId: string) => AskingSession | null | undefined;
    row: (sessionId: string) => TranscriptRow | null | undefined;
  };
  transcripts: Pick<TranscriptReads, 'pendingCalls'>;
  /** Types a key into the session's terminal; false when it did not take it. */
  type: (sessionId: string, key: string) => boolean;
  /** The user keeps the agents' words in the alerts of this computer. */
  mayQuote: () => boolean;
  wait?: (ms: number) => Promise<void>;
}

/** The request is told a little before the call is in the transcript. */
const LOOKS = 4;
const LOOK_MS = 250;

const GONE = 'The session does not ask this any more. Look at it before you answer.';
const NOT_TYPED = 'The terminal of the session did not take the answer. Answer there.';

const pause = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

export type PermissionAnswer = { ok: true } | { error: string };

export class AskedPermissions {
  readonly #deps: AskedPermissionsDeps;
  /** The last words each session asked the user with. */
  readonly #words = new Map<string, string>();
  /** The sessions whose request was looked for and is not certain. */
  readonly #unknown = new Set<string>();
  /** The calls answered here: a second key would answer the next request. */
  readonly #answered = new Set<string>();

  constructor(deps: AskedPermissionsDeps) {
    this.#deps = deps;
  }

  /** Every event of the app comes here. */
  hear(channel: string, [sessionId, words, kind]: readonly unknown[]): void {
    if (typeof sessionId !== 'string') return;
    if (channel === 'terminal-notification' && kind === 'attention') {
      if (this.#words.get(sessionId) !== words) this.#unknown.delete(sessionId);
      this.#words.set(sessionId, String(words));
    } else if (channel === 'process-exited' || (channel === 'terminal-notification' && kind === 'answered') || (channel === 'cli-busy-state' && words === true)) this.#forget(sessionId);
  }

  /** What the session asks a permission for; null when it asks none, or when it is not certain what for. */
  async of(sessionId: string): Promise<PermissionCall | null> {
    for (let look = 1; ; look += 1) {
      const call = await this.#read(sessionId);
      if (call) return this.#answered.has(call.callId) ? null : call;
      if (look === LOOKS || this.#unknown.has(sessionId) || !this.#wordsOf(sessionId)) break;
      await (this.#deps.wait ?? pause)(LOOK_MS);
    }
    // It is not looked for as long the next time.
    this.#unknown.add(sessionId);
    return null;
  }

  async answer(sessionId: string, callId: string, yes: boolean): Promise<PermissionAnswer> {
    const call = await this.#read(sessionId);
    if (call?.callId !== callId || this.#answered.has(callId)) return { error: GONE };
    this.#answered.add(callId);
    if (this.#deps.type(sessionId, yes ? ALLOW_KEY : DENY_KEY)) return { ok: true };
    this.#answered.delete(callId);
    return { error: NOT_TYPED };
  }

  #forget(sessionId: string): void {
    this.#words.delete(sessionId);
    this.#unknown.delete(sessionId);
  }

  /** The words of a request of Claude Code's that waits now. */
  #wordsOf(sessionId: string): string | null {
    const session = this.#deps.sessions.live(sessionId);
    const words = this.#words.get(sessionId);
    if (!words || !session?._needsAttention || session.exited || (session.runtime ?? 'claude') !== 'claude') return null;
    return askedKindOf(words, session._cliTitle) === 'permission' ? words : null;
  }

  async #read(sessionId: string): Promise<PermissionCall | null> {
    const row = this.#deps.sessions.row(sessionId);
    if (!row || !this.#wordsOf(sessionId) || !this.#deps.mayQuote()) return null;
    const pending = await this.#deps.transcripts.pendingCalls(row).catch(() => []);
    // It may have been answered in the terminal while the transcript was read.
    const words = this.#wordsOf(sessionId);
    return words ? askedCall(pending, words) : null;
  }
}

export function registerAskedPermissions(ipcMain: IpcMainLike, permissions: Pick<AskedPermissions, 'of' | 'answer'>): void {
  ipcMain.handle('get-asked-permission', (_event: unknown, sessionId: unknown) => (typeof sessionId === 'string' ? permissions.of(sessionId) : null));
  ipcMain.handle('answer-permission', (_event: unknown, sessionId: unknown, callId: unknown, yes: unknown): Promise<PermissionAnswer> | PermissionAnswer => {
    if (typeof sessionId !== 'string' || typeof callId !== 'string' || typeof yes !== 'boolean') return { error: GONE };
    return permissions.answer(sessionId, callId, yes);
  });
}
