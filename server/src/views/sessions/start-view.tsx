// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The start page, as the desktop's: "Pick up where you left off" with the latest sessions, each with what it waits for,
// and "Start something" with a new session and a new project. "." opens the menu of a session.
import type { LiveState, Project, Session } from '@axiboard/shared/remote/dto';
import { projectOf } from '@axiboard/shared/session-places';
import { relativeTime, sessionTitle, shownState, type Notices } from '@axiboard/shared/session-rows';
import { latestFirst, startAction, startSays, type StartState } from '@axiboard/shared/start-page';
import { useContext, useState, type ReactNode } from 'react';
import { useOpenMenu } from '../../ui/command-registry';
import type { ViewProps } from '../../ui/contract';
import { useKeys, useShell } from '../../ui/hooks';
import { List, Message, type ListRow } from '../../ui/kit';
import { useLiveSessions, type LiveSessions } from '../../ui/live-sessions';
import { PreferencesContext } from '../../ui/preferences';
import { sessionsOf } from '../../ui/sidebar-model';
import { useNow } from '../attempt';
import { isRunning } from './list-model';
import { markOf } from './list-rows';
import { openSession, resume, type Deps } from './session-actions';

type StartRow = { readonly kind: 'heading'; readonly key: string; readonly label: string } | { readonly kind: 'latest'; readonly key: string; readonly session: Session; readonly list: ListRow } | { readonly kind: 'new' | 'project'; readonly key: string; readonly list: ListRow };

function stateOf(id: string, data: { live: Readonly<Record<string, LiveState>>; notices: Notices }): StartState {
  const state = data.live[id];
  if (state?.attention || data.notices.attention.has(id)) return 'attention';
  if (data.notices.ready.has(id)) return 'ready';
  if (state?.busy) return 'busy';
  if (!isRunning(data, id)) return 'closed';
  return state?.awaiting ? 'awaiting' : 'open';
}

/** When the last thing happened in it: the start of the turn at work, else its last message. */
function timeOf(session: Session, { live }: LiveSessions): number {
  const state = live[session.sessionId];
  if (state?.busy && state.busySince !== undefined) return state.busySince;
  return Date.parse(session.modified || session.created || '') || 0;
}

const folderName = (session: Session, projects: readonly Project[]): string => projectOf(session, projects)?.name ?? session.projectPath.split('/').findLast(Boolean) ?? '';

function latestRow(session: Session, data: LiveSessions, now: number): StartRow {
  const id = session.sessionId;
  const state = stateOf(id, data);
  const says = startSays(state, relativeTime(new Date(timeOf(session, data)).toISOString(), now));
  const detail = [startAction(state, session.type === 'terminal'), folderName(session, data.projects), says].filter(Boolean).join(' · ');
  const { mark, tone } = markOf(shownState(id, data.live[id], data.notices));
  return { kind: 'latest', key: id, session, list: { title: sessionTitle(session), detail, mark, tone, indent: 1 } };
}

const START: readonly StartRow[] = [
  { kind: 'heading', key: 'start', label: 'Start something' },
  { kind: 'new', key: 'new', list: { title: '+ New session', detail: 'In a project you have. Claude Code, Codex, OpenCode or a terminal.', indent: 1 } },
  { kind: 'project', key: 'project', list: { title: '+ New project', detail: 'Attach the folders it works in. They stay where they are.', indent: 1 } },
];

function rowsOf(data: LiveSessions, now: number): StartRow[] {
  const sessions = sessionsOf(data).filter((session) => !session.archived);
  const asks = (session: Session): boolean => stateOf(session.sessionId, data) === 'attention';
  const latest = latestFirst(sessions, asks, (session) => timeOf(session, data)).map((session) => latestRow(session, data, now));
  const head: StartRow[] = latest.length ? [{ kind: 'heading', key: 'latest', label: 'Pick up where you left off' }] : [];
  return [...head, ...latest, ...START];
}

const listRowOf = (row: StartRow): ListRow => (row.kind === 'heading' ? { title: row.label, tone: 'accent' } : row.list);

export function StartView({ focused }: ViewProps): ReactNode {
  const { link, dialogs, navigation } = useShell();
  const data = useLiveSessions();
  const openMenu = useOpenMenu();
  const deps: Deps = { link, dialogs, navigation, reload: data.reload, preferences: useContext(PreferencesContext) };
  const now = useNow();
  const start = (): void => navigation.open('sessions.new', {});
  const project = (): void => deps.navigation.open('projects.new', {});
  const open = (row: StartRow): void => {
    if (row.kind === 'new') start();
    else if (row.kind === 'project') project();
    else if (row.kind === 'latest') {
      // "Resume" starts it; the others show it.
      if (startAction(stateOf(row.key, data), row.session.type === 'terminal') === 'Resume') void resume(deps, row.session);
      else openSession(deps, row.session, (id) => isRunning(data, id));
    }
  };
  const menu = (row: StartRow): void => {
    if (row.kind === 'latest') openMenu({ sessionId: row.key });
  };
  // No row before the sessions are read: the cursor would stay on "New session" when they come over it.
  const rows = data.loading ? [] : rowsOf(data, now);
  const [selected, setSelected] = useState<string | null>(null);
  const current = rows.find((row) => row.key === selected);
  useKeys(focused, [{ key: 'n', label: 'new session', run: start }, { key: 'p', label: 'new project', run: project }, ...(current?.kind === 'latest' ? [{ key: '.', label: 'menu', run: () => menu(current) }] : [])]);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      {data.error ? <Message text={`Error: ${data.error}`} tone="danger" /> : null}
      {data.loading ? <Message text="Loading…" /> : null}
      <List items={rows} keyOf={(row) => row.key} row={listRowOf} focused={focused} skips={(row) => row.kind === 'heading'} onSelect={(row) => setSelected(row.key)} onOpen={open} onMenu={menu} />
    </box>
  );
}
