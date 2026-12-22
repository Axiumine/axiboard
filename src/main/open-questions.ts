// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The questions the open sessions still wait on, for the notification center
// (views/notifications/OpenQuestions.tsx). Worked out each time it is asked,
// from the transcripts (open-question-read.ts): only the calls the user
// dismissed are saved. Settings › Features turns it off, and then nothing is read.

import type { OpenQuestion } from '../common/ipc/notifications-api';
import { isList } from '../common/unknown-values';
import { ATTENTION_BODY, cleanAlertText } from './alert-words';
import type { IpcMainLike } from './ipc/handler-types';
import type { FoundQuestion } from './open-question-read';
import { sessionStates, type LiveSession, type SessionState } from './session-states';
import type { TranscriptRow } from './transcript-ops';
import type { TranscriptReads } from './transcript-reads';

interface OpenQuestionsDeps {
  sessions: {
    all: () => Iterable<[string, LiveSession], unknown, unknown>;
    row: (sessionId: string) => TranscriptRow | null | undefined;
    meta: (sessionId: string) => { archived?: number | null } | null | undefined;
  };
  transcripts: Pick<TranscriptReads, 'openQuestion'>;
  /** The session's name and project, as the lists show them. */
  about: (sessionId: string) => { session: string; project: string | null };
  settings: () => { showOpenQuestions: boolean; agentTextComputer: boolean };
  store: { getSetting: (key: string) => unknown; setSetting: (key: string, value: unknown) => void };
}

/** A session as far as its last read told: `asking` when the next one must read it again. */
interface Known {
  stamp: string;
  asking: boolean;
  question: FoundQuestion | null;
}

/** The setting with the calls dismissed: ids only, no text and no project. */
const DISMISSED = 'dismissedQuestions';
const MAX_DISMISSED = 200;
/** The CLIs whose transcript holds the questions; a session with none named is Claude Code's. */
const ASKING_CLIS = new Set<string | null>([null, 'claude', 'opencode']);

const keyOf = (state: SessionState): string => `${state.sessionId} ${state.startedAt}`;

interface Candidate {
  state: SessionState;
  row: TranscriptRow;
}

/** The live sessions that may be asking, each with its row. */
function candidates({ sessions }: OpenQuestionsDeps): Candidate[] {
  return sessionStates(sessions.all()).flatMap((state) => {
    if (state.type !== 'cli' || state.exited || !ASKING_CLIS.has(state.runtime) || sessions.meta(state.sessionId)?.archived) return [];
    const row = sessions.row(state.sessionId);
    return row ? [{ state, row }] : [];
  });
}

/** Reads a session again; a file that did not change keeps what was found in it. */
async function readAgain({ transcripts }: OpenQuestionsDeps, state: SessionState, row: TranscriptRow, known: Known | undefined): Promise<Known> {
  const { stamp = '', question: before = null } = known ?? {};
  const read = await transcripts.openQuestion(row, state.startedAt ?? 0, stamp);
  const question = read.question === undefined ? before : read.question;
  return { stamp: read.stamp, asking: state.attention || !!question, question };
}

/** The question of one session, read only when what is known of it may have changed. */
async function questionOf(deps: OpenQuestionsDeps, cache: Map<string, Known>, { state, row }: Candidate): Promise<FoundQuestion | null> {
  const key = keyOf(state);
  // It works and asks nothing.
  if (state.busy && !state.attention) {
    cache.delete(key);
    return null;
  }
  const known = cache.get(key);
  // A database is read whole, so only while it asks, once it stops and after it worked.
  if (known?.stamp === '' && !known.asking && !state.attention) return known.question;
  const next = await readAgain(deps, state, row, known);
  cache.set(key, next);
  return next.question;
}

function createOpenQuestions(deps: OpenQuestionsDeps) {
  const cache = new Map<string, Known>();
  const dismissed = (): unknown[] => {
    const saved = deps.store.getSetting(DISMISSED);
    return isList(saved) ? saved : [];
  };

  function shown(sessionId: string, { text, ...question }: FoundQuestion): OpenQuestion {
    const about = deps.about(sessionId);
    const quoted = deps.settings().agentTextComputer && cleanAlertText(text);
    return { ...question, sessionId, session: about.session || 'A session', project: about.project, text: quoted || ATTENTION_BODY };
  }

  /** The newest first. A session that cannot be read is left out, and read again the next time. */
  async function list(): Promise<OpenQuestion[]> {
    if (!deps.settings().showOpenQuestions) {
      cache.clear();
      return [];
    }
    const sessions = candidates(deps);
    const keys = new Set(sessions.map(({ state }) => keyOf(state)));
    for (const key of cache.keys()) if (!keys.has(key)) cache.delete(key);
    const found = await Promise.all(sessions.map(async (candidate) => {
      const question = await questionOf(deps, cache, candidate).catch(() => null);
      return question ? [{ sessionId: candidate.state.sessionId, question }] : [];
    }));
    // Asked after the reads: one dismissed while they ran is not shown.
    const gone = new Set(dismissed());
    return found.flat().filter(({ question }) => !gone.has(question.callId))
      .map(({ sessionId, question }) => shown(sessionId, question))
      .sort((a, b) => b.at - a.at);
  }

  function dismiss(callId: unknown): void {
    if (typeof callId !== 'string' || !callId) return;
    deps.store.setSetting(DISMISSED, [...dismissed().filter((id) => id !== callId), callId].slice(-MAX_DISMISSED));
  }

  return { list, dismiss };
}

/** The handlers of the windows. `open` brings a live session to the front, and says whether there was one. */
function registerOpenQuestions(ipcMain: IpcMainLike, questions: ReturnType<typeof createOpenQuestions>, open: (sessionId: string) => boolean): void {
  ipcMain.handle('get-open-questions', () => questions.list());
  ipcMain.handle('dismiss-open-question', (_event: unknown, callId: unknown) => { questions.dismiss(callId); });
  ipcMain.handle('open-question-session', (_event: unknown, sessionId: unknown) => ({ opened: typeof sessionId === 'string' && open(sessionId) }));
}

export { createOpenQuestions, registerOpenQuestions, MAX_DISMISSED };
export type { OpenQuestionsDeps };
