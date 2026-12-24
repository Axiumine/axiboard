// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sessions of the project, each with its terminal when it has one; and what they wait for the user to answer: Axiboard's
// own questions, the agents' questions, the changes they want reviewed, and the sessions that wait for a permission or for
// the approval of a plan. Which of the two, and since when, is in their marks (visits.ts); one that did not say what it
// waits for is told as it is.
import type { SessionsSource, WaitingItem, WaitingSource } from '../../../../shared/src/overview/sources';
import type { Confirmation, LiveState, Session } from '../../../../shared/src/remote/dto';
import type { OpenQuestionDto } from '../../../../shared/src/remote/dto-session-extras';
import { ATTENTION_BODY } from '../../alert-words';
import type { SessionState } from '../../session-states';
import { listIn, type ReadTools, type SourceReader } from '../reading';
import type { SessionMark, SessionMarks } from '../visits';

/** A change an agent opened for review and nobody answered yet (mcp-bridge.ts). */
export interface PendingDiff {
  sessionId: string;
  diffId: string;
  oldFilePath: string | undefined;
  tabName: string | undefined;
  openedAt: number;
}

export interface WaitingDeps {
  pendingDiffs: () => readonly PendingDiff[];
  titleOf: (sessionId: string) => string;
  marks: Pick<SessionMarks, 'of'>;
}

type Untitled = WaitingItem extends infer Item ? Item extends WaitingItem ? Omit<Item, 'session'> : never : never;

/** A list a handler gives, as that handler declares it. */
async function listFrom<T>(ask: ReadTools['ask'], channel: string, what: string): Promise<T[]> {
  return listIn(await ask<unknown>(channel), what) as T[];
}

/** Without how full its context is and how long it has been quiet: their events are not among those of this source. */
const liveOf = ({ busy, attention, exited, starting, subagents }: SessionState): LiveState => ({ busy, attention, exited, starting, subagents });

/** `listed`: the sessions of the lists, those of every project (session-cache.ts); an archived one is in none. */
export function sessionsReader({ listed }: { listed: () => readonly Session[] }): SourceReader<SessionsSource, 'now'> {
  return {
    kind: 'now',
    events: ['cli-busy-state', 'terminal-notification', 'process-exited', 'session-detected', 'session-forked', 'confirmations-changed', 'projects-changed'],
    async read(_project, { ask, sessionIds }) {
      const states = await listFrom<SessionState>(ask, 'get-session-states', 'the live sessions');
      const live = new Map(states.map(state => [state.sessionId, liveOf(state)]));
      const own = sessionIds();
      return { value: { sessions: listed().filter(({ sessionId }) => own.has(sessionId)).map(session => ({ session, live: live.get(session.sessionId) ?? null })) } };
    },
  };
}

const ofConfirmation = (confirmation: Confirmation): Untitled =>
  ({ kind: 'confirmation', sessionId: confirmation.sessionId, askedAt: confirmation.askedAt, confirmation });

/** With the agents' words switched off the text only says that it waits: that is no text of the question. */
const ofQuestion = ({ sessionId, callId, text, more, at }: OpenQuestionDto): Untitled =>
  ({ kind: 'question', sessionId, askedAt: at, callId, text: text === ATTENTION_BODY ? null : text, more });

const ofDiff = ({ sessionId, diffId, oldFilePath, tabName, openedAt }: PendingDiff): Untitled =>
  ({ kind: 'diff', sessionId, askedAt: openedAt, diffId, file: oldFilePath || tabName || null });

function ofMark(sessionId: string, mark: SessionMark | undefined): Untitled {
  if (!mark?.isAsking || mark.askedAt === null) return { kind: 'attention', sessionId };
  // The text of a question is not in the mark: where it can be shown, it is told already.
  const kind = mark.askedKind === 'permission' || mark.askedKind === 'plan' ? mark.askedKind : 'attention';
  return { kind, sessionId, askedAt: Date.parse(mark.askedAt) };
}

/** The sessions that ask for the user, but for those whose question is already told. */
function ofStates(states: readonly SessionState[], told: ReadonlySet<string>, marks: WaitingDeps['marks']): Untitled[] {
  const asking = states.filter(({ sessionId, attention, exited }) => attention && !exited && !told.has(sessionId)).map(({ sessionId }) => sessionId);
  if (!asking.length) return [];
  const known = marks.of(new Set(asking));
  return asking.map(sessionId => ofMark(sessionId, known.get(sessionId)));
}

export function waitingReader({ pendingDiffs, titleOf, marks }: WaitingDeps): SourceReader<WaitingSource, 'now'> {
  return {
    kind: 'now',
    events: [
      'terminal-notification', 'cli-busy-state', 'confirmations-changed', 'mcp-open-diff', 'mcp-close-tab', 'mcp-diff-resolved', 'mcp-close-all-diffs',
      'process-exited', 'session-detected', 'session-forked', 'global-settings-changed',
    ],
    async read(_project, { ask, sessionIds }) {
      const [confirmations, questions, states] = await Promise.all([
        listFrom<Confirmation>(ask, 'get-confirmations', 'the questions to confirm'),
        listFrom<OpenQuestionDto>(ask, 'get-open-questions', 'the open questions'),
        listFrom<SessionState>(ask, 'get-session-states', 'the live sessions'),
      ]);
      const told = [...confirmations.map(ofConfirmation), ...questions.map(ofQuestion), ...pendingDiffs().map(ofDiff)];
      const everywhere = [...told, ...ofStates(states, new Set(told.map(({ sessionId }) => sessionId)), marks)];
      // Most of the time nothing waits, and then the sessions of the project need not be listed.
      const own = everywhere.length ? sessionIds() : new Set<string>();
      const items = everywhere.filter(({ sessionId }) => own.has(sessionId)).map(item => ({ ...item, session: titleOf(item.sessionId) }));
      return { value: { items } };
    },
  };
}
