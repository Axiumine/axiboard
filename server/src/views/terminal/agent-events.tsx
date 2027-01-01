// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Hears what agents propose and open, whatever view is on screen, and answers what the computer asks of its window; and
// a session that ends with nothing to come back to leaves (gone-sessions.ts). It draws nothing. open_in_axiboard is asked only while
// somebody looks at the session that wants it (manage/open-in-app); here it also never takes the keyboard from a terminal
// that is being typed in.
import { diffsFrom } from '@axiboard/shared/ide-diffs';
import { sessionTitle } from '@axiboard/shared/session-rows';
import { useEffect, useState } from 'react';
import { ask, diffEvent, inUse, knownDiffs, showFile, type Asked } from '../../ui/agent-shows';
import type { Link } from '../../link/link';
import type { FrontProps, ViewTarget } from '../../ui/contract';
import { useEngineEvent, useShell } from '../../ui/hooks';
import { isRecord } from '../../ui/record';
import { sessionsOf } from '../../ui/sidebar-model';
import { keepOutput } from './last-output';
import { useGoneSessions } from './gone-sessions';
import { useKeptTabs } from './panel-tabs';
import { createQuietFiles, type QuietFiles } from './quiet-files';

/** The tabs open_in_axiboard names, and the views that are them here. */
const TABS: Readonly<Record<string, { viewId: string; title: string }>> = {
  overview: { viewId: 'overview.main', title: 'Overview' },
  plan: { viewId: 'plan.plan', title: 'Plan' },
  todos: { viewId: 'plan.todos', title: 'Todos' },
  files: { viewId: 'files.tree', title: 'Files' },
  git: { viewId: 'git.changes', title: 'Git' },
  settings: { viewId: 'projects.settings', title: 'Settings' },
};

const textOf = (value: unknown): string => (typeof value === 'string' ? value : '');

/** Where the computer asks to go, or null for what is not here. */
export function destinationOf(request: unknown, data: FrontProps['data']): Asked | null {
  const { kind, sessionId, projectId, tab } = isRecord(request) ? request : {};
  if (kind === 'session' && typeof sessionId === 'string') {
    const session = sessionsOf(data).find((one) => one.sessionId === sessionId);
    const viewId = data.live[sessionId] ? 'terminal.live' : 'sessions.chat';
    return { viewId, target: { sessionId }, label: session ? sessionTitle(session) : 'a session' };
  }
  const wanted = kind === 'project_tab' ? TABS[textOf(tab)] : undefined;
  const project = data.projects.find((one) => one.id === projectId);
  return wanted && project ? { viewId: wanted.viewId, target: { projectId: project.id }, label: `${wanted.title} of ${project.name}` } : null;
}

/** What read_axiboard is told the user has in front; a place with no view is one it takes as unknown. */
export function placeOfTarget({ sessionId, projectId }: ViewTarget): { view: string; sessionId?: string; projectId?: string } {
  if (sessionId) return { view: 'session', sessionId };
  return projectId ? { view: 'project', projectId } : { view: '' };
}

/** The changes that already waited when the interface came up. */
function useKnownDiffs(): void {
  const { link } = useShell();
  useEffect(() => {
    if (!link.has('list-pending-diffs')) return;
    // One that cannot be read now is heard of by its event, and is in Changes to review.
    link.request('list-pending-diffs').then(
      (list) => knownDiffs(link, diffsFrom(list)),
      () => undefined,
    );
  }, [link]);
}

/** The files that wait for their terminal to be quiet. */
function useQuietFiles(link: Link): QuietFiles {
  const [quiet] = useState(() => createQuietFiles(link));
  useEffect(() => quiet.stop, [quiet]);
  return quiet;
}

export function TerminalFront({ target, data }: FrontProps): null {
  const { link, navigation } = useShell();
  useKnownDiffs();
  useKeptTabs();
  useGoneSessions(target, data);
  const quiet = useQuietFiles(link);
  const opened = ([sessionId, file]: readonly unknown[]): void => {
    if (typeof sessionId !== 'string' || !isRecord(file) || typeof file['filePath'] !== 'string') return;
    const { line, column } = file;
    const shown = { filePath: file['filePath'], line: typeof line === 'number' ? line : undefined, column: typeof column === 'number' ? column : undefined };
    if (inUse(link, sessionId)) quiet.hold(sessionId, shown);
    else showFile(link, sessionId, shown);
  };
  /** The one who asks is the session in front: the computer asks only while it is looked at. */
  const goTo = (request: unknown): void => {
    const asked = destinationOf(request, data);
    if (!asked) return;
    const from = target.sessionId;
    if (from && inUse(link, from)) ask(link, from, asked);
    else navigation.open(asked.viewId, asked.target);
  };
  const ended = ([sessionId, output]: readonly unknown[]): void => {
    if (typeof sessionId === 'string') keepOutput(link, sessionId, typeof output === 'string' ? output : null);
  };
  const renamed = ([from, to]: readonly unknown[]): void => {
    if (typeof from === 'string' && typeof to === 'string') quiet.rekey(from, to);
  };
  const answerPlace = (id: unknown): void => {
    if (typeof id !== 'number') return;
    // Unanswered, the computer takes it that nothing is in front.
    link.computer('answer-place-folder', id, target.folder ?? null, placeOfTarget(target)).catch(() => undefined);
  };
  useEngineEvent(({ event, args }) => {
    if (event === 'session-detected' || event === 'session-forked') renamed(args);
    if (event === 'mcp-open-file') opened(args);
    else if (event === 'open-in-app') goTo(args[0]);
    else if (event === 'place-folder-asked') answerPlace(args[0]);
    else if (event === 'session-last-output') ended(args);
    else diffEvent(link, event, args);
  });
  return null;
}
