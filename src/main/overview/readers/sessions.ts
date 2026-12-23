// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the sessions of the project wait for the user to answer: Axiboard's own questions, the agents' questions, the
// changes they want reviewed, and the sessions that say they wait without the app knowing for what. Whether that is a
// permission or a plan to approve is not known: the agents give both the same mark.
import type { WaitingItem, WaitingSource } from '../../../../shared/src/overview/sources';
import type { Confirmation } from '../../../../shared/src/remote/dto';
import type { OpenQuestionDto } from '../../../../shared/src/remote/dto-session-extras';
import { ATTENTION_BODY } from '../../alert-words';
import type { SessionState } from '../../session-states';
import { listIn, type ReadTools, type SourceReader } from '../reading';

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
}

type Untitled = WaitingItem extends infer Item ? Item extends WaitingItem ? Omit<Item, 'session'> : never : never;

/** A list a handler gives, as that handler declares it. */
async function listFrom<T>(ask: ReadTools['ask'], channel: string, what: string): Promise<T[]> {
  return listIn(await ask<unknown>(channel), what) as T[];
}

const ofConfirmation = (confirmation: Confirmation): Untitled =>
  ({ kind: 'confirmation', sessionId: confirmation.sessionId, askedAt: confirmation.askedAt, confirmation });

/** With the agents' words switched off the text only says that it waits: that is no text of the question. */
const ofQuestion = ({ sessionId, callId, text, more, at }: OpenQuestionDto): Untitled =>
  ({ kind: 'question', sessionId, askedAt: at, callId, text: text === ATTENTION_BODY ? null : text, more });

const ofDiff = ({ sessionId, diffId, oldFilePath, tabName, openedAt }: PendingDiff): Untitled =>
  ({ kind: 'diff', sessionId, askedAt: openedAt, diffId, file: oldFilePath || tabName || null });

/** The sessions that ask for the user, but for those whose question is already told. */
function ofStates(states: readonly SessionState[], told: ReadonlySet<string>): Untitled[] {
  return states.filter(({ sessionId, attention, exited }) => attention && !exited && !told.has(sessionId))
    .map(({ sessionId }) => ({ kind: 'attention', sessionId }));
}

export function waitingReader({ pendingDiffs, titleOf }: WaitingDeps): SourceReader<WaitingSource> {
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
      const everywhere = [...told, ...ofStates(states, new Set(told.map(({ sessionId }) => sessionId)))];
      // Most of the time nothing waits, and then the sessions of the project need not be listed.
      const own = everywhere.length ? sessionIds() : new Set<string>();
      const items = everywhere.filter(({ sessionId }) => own.has(sessionId)).map(item => ({ ...item, session: titleOf(item.sessionId) }));
      return { value: { items } };
    },
  };
}
