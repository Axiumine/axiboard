// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// widgets/preload.ts — the widgets of local.sh: which folders of the project have one, and the sessions that started before
// it changed. What is in it is never read: only that it is there, when it changed, and whether git would commit it.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { ENV_FILE_NAME } from '../../env-files-model';
import { CATALOG } from '../catalog';
import { baseName } from '../paths';
import type { EnvFolder, EnvSource, RestartSource, StaleSession, UnreadFolder } from '../sources-files';
import type { Row, Tone, Trouble, WidgetView } from '../types';
import { fromSources, softSource } from '../view-state';
import { clockText } from '../when';
import type { WidgetDef, WidgetInput } from '../widget';
import { noneOr } from './git-words';
import { nameOf } from './session-words';

/** The first to see to come first: a file that git would commit, then what nobody knows. */
const SIGNS = {
  open: { state: 'not ignored by Git', tone: 'warn' },
  unknown: { state: 'cannot be read', tone: 'warn' },
  present: { state: 'present', tone: 'good' },
  none: { state: 'not present', tone: 'neutral' },
} as const satisfies Readonly<Record<string, { state: string; tone: Tone }>>;
type Sign = keyof typeof SIGNS;
const ORDER: readonly Sign[] = ['open', 'unknown', 'present', 'none'];

function signOf({ hasFile, isIgnored, unread }: EnvFolder): Sign {
  if (unread !== undefined) return 'unknown';
  if (!hasFile) return 'none';
  return isIgnored === false ? 'open' : 'present';
}

function envRow(folder: EnvFolder): Row {
  const { path, isOwn, unread } = folder;
  return {
    key: path,
    icon: 'folder',
    text: isOwn ? 'Project folder' : baseName(path),
    ...SIGNS[signOf(folder)],
    ...(unread !== undefined && { detail: unread }),
    open: { op: 'open-tab', tab: 'env', repoPath: path },
  };
}

function preloadView({ folders }: EnvSource): WidgetView {
  if (!folders.length) return { state: 'empty', text: 'No folders' };
  const placeOf = (folder: EnvFolder): number => ORDER.indexOf(signOf(folder));
  const rows = [...folders].sort((a, b) => placeOf(a) - placeOf(b)).map(envRow);
  return { state: 'ready', body: { kind: 'rows', rows }, count: ENV_FILE_NAME, total: rows.length };
}

const preload: WidgetDef = {
  ...CATALOG.preload,
  sources: ['env'],
  shape: 'rows',
  view: (input) => fromSources(input, ['env'], ({ env }) => preloadView(env)),
};

/** The question before a session that works is restarted: the handlers ask it too, when it began to work since. */
const RESTART_QUESTION = 'This session is working. Restart it anyway?';

function staleRow({ sessionId, title, folder, startedAt, busy }: StaleSession, now: number): Row {
  return {
    key: sessionId,
    icon: 'session',
    text: nameOf(title),
    detail: `${folder} · started at ${clockText(startedAt, now)}`,
    ...(busy ? { state: 'working', tone: 'busy' } : { tone: 'warn' }),
    open: { op: 'open-session', id: sessionId },
    buttons: [{ label: 'Restart', action: { op: 'restart-session', id: sessionId, busy }, ...(busy && { confirm: RESTART_QUESTION }) }],
  };
}

function unreadTrouble(unread: readonly UnreadFolder[]): Trouble | undefined {
  if (!unread.length) return undefined;
  const which = unread.length === 1 ? 'a folder' : `${unread.length} folders`;
  return {
    text: `Could not look at ${which}`,
    why: unread.map(({ message }) => message).join('\n'),
    act: { label: 'Retry', action: { op: 'read-again', sources: ['restart'] } },
  };
}

/** Its tools run in a service that all its sessions share: a restart of the session leaves that as it is. */
const OPENCODE = 'OpenCode loads local.sh when its service starts: its sessions are not listed';

function staleView({ sessions, openCode, unread }: RestartSource, now: number): WidgetView {
  const trouble = unreadTrouble(unread);
  if (!sessions.length) return noneOr(openCode ? 'Nothing to restart but the service of OpenCode' : 'Nothing to restart', trouble);
  return {
    state: 'ready',
    body: { kind: 'rows', rows: sessions.map((session) => staleRow(session, now)) },
    total: sessions.length,
    count: `${sessions.length}${trouble ? '+' : ''}`,
    ...(trouble && { isLeast: true, trouble }),
    ...(openCode > 0 && { note: OPENCODE }),
  };
}

const stale: WidgetDef = {
  ...CATALOG.stale,
  sources: ['restart'],
  shape: 'rows',
  view: (input) => fromSources(input, ['restart'], ({ restart }) => staleView(restart, input.now)),
};

/** What the Preload tab of both apps shows: the sessions to restart, and the notes under them. What was last read stays while it cannot be read again. */
function staleList(sources: WidgetInput['sources']): { sessions: readonly StaleSession[]; notes: string[] } {
  const { sessions, openCode, unread } = softSource({ sources, now: 0 }, 'restart') ?? { sessions: [], openCode: 0, unread: [] };
  const why = sources.restart?.state === 'error' ? [sources.restart.message] : unread.map(({ message }) => message);
  const notes: string[] = [];
  if (openCode) notes.push("OpenCode sessions are not listed: their tools run in OpenCode's shared service, which gets the new variables only after the service itself restarts.");
  if (why.length) notes.push(`Could not tell every session to restart: ${why.join(' ')}`);
  return { sessions, notes };
}

export { preload, RESTART_QUESTION, stale, staleList };
