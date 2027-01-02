// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sessions of the project that have a terminal, and what they wait for the user to answer: Axiboard's own questions,
// the agents' questions, the changes they want reviewed, and the sessions that wait for a permission or for the approval
// of a plan. Which of the two, and since when, is in their marks (visits.ts); one that did not say what it waits for is
// told as it is. There is one rule of what waits (readWaits), for every source that says it of a session: no widget says of
// one that it works while another says that it waits.
import { EVERYWHERE } from '../../../../shared/src/overview/everywhere';
import type { OpenSession, SessionsSource, WaitingItem, WaitingSource } from '../../../../shared/src/overview/sources-sessions';
import type { PermissionCall } from '../../../../shared/src/permission-call';
import type { Confirmation } from '../../../../shared/src/remote/dto';
import type { OpenQuestion } from '../../../common/ipc/notifications-api';
import { ATTENTION_BODY } from '../../alert-words';
import type { SessionState } from '../../session-states';
import type { OpenTerminal, ProjectSessions } from '../project-sessions';
import { listFrom, type ReadTools, type SourceReader } from '../reading';
import { MARKS_CHANGED, type SessionMark, type SessionMarks } from '../visits';

/** A change an agent opened for review and nobody answered yet (mcp-bridge.ts). */
export interface PendingDiff {
  sessionId: string;
  diffId: string;
  oldFilePath: string | undefined;
  tabName: string | undefined;
  openedAt: number;
}

export interface OpenSessionsDeps {
  pendingDiffs: () => readonly PendingDiff[];
  sessions: Pick<ProjectSessions, 'among' | 'openIn' | 'idNow' | 'titleOf' | 'ownerOf'>;
}

export interface WaitingDeps extends OpenSessionsDeps {
  marks: Pick<SessionMarks, 'of'>;
}

type Untitled = WaitingItem extends infer Item ? (Item extends WaitingItem ? Omit<Item, 'session'> : never) : never;

const ofConfirmation = (confirmation: Confirmation): Untitled => ({ kind: 'confirmation', sessionId: confirmation.sessionId, askedAt: confirmation.askedAt, confirmation });

/** With the agents' words switched off the text only says that it waits: that is no text of the question. */
const ofQuestion = ({ sessionId, callId, text, more, at }: OpenQuestion): Untitled => ({ kind: 'question', sessionId, askedAt: at, callId, text: text === ATTENTION_BODY ? null : text, more });

const ofDiff = ({ sessionId, diffId, oldFilePath, tabName, openedAt }: PendingDiff): Untitled => ({ kind: 'diff', sessionId, askedAt: openedAt, diffId, file: oldFilePath || tabName || null });

function ofMark(sessionId: string, mark: SessionMark | undefined): Untitled {
  if (!mark?.isAsking || mark.askedAt === null) return { kind: 'attention', sessionId };
  // The text of a question is not in the mark: where it can be shown, it is told already.
  const kind = mark.askedKind === 'permission' || mark.askedKind === 'plan' ? mark.askedKind : 'attention';
  return { kind, sessionId, askedAt: Date.parse(mark.askedAt) };
}

/** With what it asks the permission for, where that is certain. */
async function withCall(ask: ReadTools['ask'], item: WaitingItem): Promise<WaitingItem> {
  if (item.kind !== 'permission') return item;
  const call = await ask<PermissionCall | null>('get-asked-permission', item.sessionId);
  return call ? { ...item, call } : item;
}

/** What waits for the user in every project, each under the id its session has now. */
interface Waits {
  /** What is asked, in words or with what it is about. */
  told: Untitled[];
  /** The sessions whose terminal says that they wait, and that say nothing else. */
  silent: string[];
  states: readonly SessionState[];
}

async function readWaits(ask: ReadTools['ask'], { pendingDiffs, sessions: { idNow } }: { pendingDiffs: OpenSessionsDeps['pendingDiffs']; sessions: Pick<ProjectSessions, 'idNow'> }): Promise<Waits> {
  const [confirmations, questions, states] = await Promise.all([
    listFrom<Confirmation>(ask, ['get-confirmations'], 'the questions to confirm'),
    // With those the user dismissed: a session that waits on one is not told in its place.
    listFrom<OpenQuestion>(ask, ['get-open-questions', true], 'the open questions'),
    listFrom<SessionState>(ask, ['get-session-states'], 'the live sessions'),
  ]);
  // A question goes on when its session has another id: it is told under that.
  const underIdNow = <T extends { sessionId: string }>(one: T): T => ({ ...one, sessionId: idNow(one.sessionId) });
  const told = [...confirmations.map(ofConfirmation), ...questions.filter(({ isDismissed }) => !isDismissed).map(ofQuestion), ...pendingDiffs().map(ofDiff)].map(underIdNow);
  const said = new Set([...told, ...questions.map(underIdNow)].map(({ sessionId }) => sessionId));
  const silent = states.filter(({ sessionId, attention, exited }) => attention && !exited && !said.has(sessionId)).map(({ sessionId }) => sessionId);
  return { told, silent, states };
}

/** The sessions with a question of theirs in sight, whatever their terminal says. */
export async function questioners(ask: ReadTools['ask'], { idNow }: Pick<ProjectSessions, 'idNow'>): Promise<Set<string>> {
  return new Set((await listFrom<OpenQuestion>(ask, ['get-open-questions'], 'the open questions')).map(({ sessionId }) => idNow(sessionId)));
}

const DIFF_EVENTS = ['mcp-open-diff', 'mcp-close-tab', 'mcp-diff-resolved', 'mcp-close-all-diffs'];
/** What a session is and does, whatever it says. */
const STATE_EVENTS = ['terminal-notification', 'cli-busy-state', 'confirmations-changed', 'process-exited', 'session-detected', 'session-forked'];
/** When what openStates tells may be another. */
export const OPEN_EVENTS = [...STATE_EVENTS, ...DIFF_EVENTS, 'global-settings-changed', 'open-questions-changed', 'cli-subagent-state'];

/** The live sessions by the id they have now, and those that wait for the user. */
export async function openStates(ask: ReadTools['ask'], from: Parameters<typeof readWaits>[1]): Promise<{ states: Map<string, SessionState>; asking: Set<string> }> {
  const { told, silent, states } = await readWaits(ask, from);
  return { states: new Map(states.map((state) => [state.sessionId, state])), asking: new Set([...told.map(({ sessionId }) => sessionId), ...silent]) };
}

/** An app outside Axiboard has no session, and its question says the project when it is about one. */
const ofAnApp = (item: Untitled): string | null => (item.kind === 'confirmation' ? (item.confirmation.projectId ?? null) : null);

const placeOf = (item: Untitled, { ownerOf }: Pick<ProjectSessions, 'ownerOf'>): string | null => ofAnApp(item) ?? ownerOf(item.sessionId) ?? null;

function ofProject(projectId: string, items: readonly Untitled[], { among }: Pick<ProjectSessions, 'among'>): Untitled[] {
  const own = among(projectId, new Set(items.map(({ sessionId }) => sessionId)));
  return items.filter((item) => own.has(item.sessionId) || ofAnApp(item) === projectId);
}

export function waitingReader({ pendingDiffs, sessions, marks }: WaitingDeps): SourceReader<WaitingSource, 'now'> {
  return {
    kind: 'now',
    events: [...STATE_EVENTS, ...DIFF_EVENTS, MARKS_CHANGED, 'global-settings-changed', 'open-questions-changed'],
    isOfAll: true,
    async read({ id: projectId }, { ask }) {
      const { told, silent } = await readWaits(ask, { pendingDiffs, sessions });
      const known = marks.of(new Set(silent));
      const everywhere = [...told, ...silent.map((sessionId) => ofMark(sessionId, known.get(sessionId)))];
      const titled = (item: Untitled): WaitingItem => ({ ...item, session: sessions.titleOf(item.sessionId) });
      const items = projectId === EVERYWHERE ? everywhere.map((item) => ({ ...titled(item), projectId: placeOf(item, sessions) })) : ofProject(projectId, everywhere, sessions).map(titled);
      return { value: { items: await Promise.all(items.map((item) => withCall(ask, item))) } };
    },
  };
}

/** No more of a live session than the widgets say. */
const liveOf = ({ busy, attention, exited, starting, subagents, context, quiet, awaiting }: SessionState): OpenSession['live'] => ({ busy, attention, exited, starting, subagents, ...(context && { context }), ...(quiet && { quiet }), ...(awaiting && { awaiting }) });

/** Since when it works; nothing for one that does not. */
const workingSince = ({ _workingSince: since }: OpenTerminal['session'], { busy, subagents, exited }: SessionState): { workingSince?: number } => (since !== undefined && (busy || subagents) && !exited ? { workingSince: since } : {});

function openSession({ id, session }: OpenTerminal, state: SessionState, { title, isAsking }: { title: string; isAsking: boolean }): OpenSession {
  const { projectPath, runtime, isPlainTerminal } = session;
  return {
    session: { sessionId: id, projectPath: projectPath ?? '', runtime: runtime ?? null, type: isPlainTerminal ? 'terminal' : 'cli' },
    live: liveOf(state),
    title: title || (isPlainTerminal ? 'Terminal' : ''),
    asks: isAsking && !state.exited,
    ...workingSince(session, state),
  };
}

export function sessionsReader({ pendingDiffs, sessions }: OpenSessionsDeps): SourceReader<SessionsSource, 'now'> {
  return {
    kind: 'now',
    events: [...OPEN_EVENTS, 'session-context', 'session-quiet', 'session-awaiting', 'projects-changed'],
    async read({ id: projectId }, { ask }) {
      const { states, asking } = await openStates(ask, { pendingDiffs, sessions });
      const open = sessions.openIn(projectId).flatMap((one) => {
        const state = states.get(one.id);
        return state ? openSession(one, state, { title: sessions.titleOf(one.id), isAsking: asking.has(one.id) }) : [];
      });
      return { value: { sessions: open } };
    },
  };
}
