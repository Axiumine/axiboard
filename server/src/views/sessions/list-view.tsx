// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Sessions list: of every project, or of one. Enter opens a session, "." or a right click its menu.
import type { SessionView } from '@axiboard/shared/session-view-model';
import type { Session } from '@axiboard/shared/remote/dto';
import { useContext, useState, type ReactNode } from 'react';
import { fieldsOf } from '../../../../src/common/unknown-values';
import type { KeyBinding, ViewProps } from '../../ui/contract';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { List, Message } from '../../ui/kit';
import { useLiveSessions } from '../../ui/live-sessions';
import { useLayouts } from '../../ui/pane-layouts';
import { PreferencesContext } from '../../ui/preferences';
import { isRunning, listRow, movedPinned, sessionList, type SessionList, type SessionRowItem } from './list-model';
import { openMenu, type MenuFacts } from './session-menu';
import { change, resume, type Deps } from './session-actions';
import { useList } from './use-list';
import { agentChoices, askView, keepView, viewOf } from './view-choices';

type Data = ReturnType<typeof useList>;

/** The choices of this list, asked for with "v" and kept for this run. */
function useView(scope: string, inProject: boolean) {
  const { dialogs } = useShell();
  const [view, setView] = useState<SessionView>(() => viewOf(scope));
  const ask = async (agents: ReturnType<typeof agentChoices>): Promise<void> => {
    const next = await askView(dialogs, view, inProject, agents);
    if (!next) return;
    keepView(scope, next);
    setView(next);
  };
  return { view, ask };
}

/** What the menu of a session needs to know of it. */
function factsOf(data: Data, session: Session, extra: Pick<MenuFacts, 'projects' | 'changed' | 'inSplit'>): MenuFacts {
  const id = session.sessionId;
  return { running: isRunning(data.facts, id), unread: data.facts.notices.ready.has(id), later: data.facts.later[id], pulls: data.facts.pullRequests[id] ?? [], ...extra };
}

function useActions(data: Data) {
  const { link, dialogs, navigation } = useShell();
  const { projects } = useLiveSessions();
  const layouts = useLayouts();
  const changed = useLoaded('changed-sessions', (engine) => (engine.has('get-changed-sessions') ? engine.request('get-changed-sessions') : Promise.resolve([])), ['session-changes-changed']);
  const deps: Deps = { link, dialogs, navigation, reload: data.reload, preferences: useContext(PreferencesContext) };
  return {
    open: (session: Session): void => {
      if (isRunning(data.facts, session.sessionId)) navigation.open('terminal.live', { sessionId: session.sessionId });
      else if (session.type !== 'terminal') navigation.open('sessions.chat', { sessionId: session.sessionId });
      else void resume(deps, session);
    },
    menu: (session: Session): void => void openMenu(deps, session, factsOf(data, session, { projects, changed: !!changed.data?.includes(session.sessionId), inSplit: !!layouts.layoutOf(session.sessionId) })),
    order: (ids: string[]): void => void change(deps, 'set-pinned-order', ids),
  };
}

function keysOf(data: Data, view: () => Promise<void>, start: () => void): KeyBinding[] {
  const keys: KeyBinding[] = [
    { key: 'n', label: 'new', run: start },
    { key: 'v', label: 'view', run: () => void view() },
    { key: 'f', label: 'search messages', run: () => void data.askSearch() },
  ];
  if (data.search) keys.push({ key: 'escape', label: 'end search', run: data.clearSearch });
  return keys;
}

/** Shift and an arrow move a pinned session among the pinned ones of its project. */
function orderKeys(rows: SessionList['rows'], id: string, order: (ids: string[]) => void): KeyBinding[] {
  const up = movedPinned(rows, id, -1);
  const down = movedPinned(rows, id, 1);
  return [...(up ? [{ key: 'shift+up', label: 'move', run: () => order(up) }] : []), ...(down ? [{ key: 'shift+down', label: 'move', run: () => order(down) }] : [])];
}

function summary(list: SessionList, data: Data): string {
  const counted = `${list.total} session${list.total === 1 ? '' : 's'} · ${list.running} running`;
  return data.search ? `${counted} · with "${data.search.query}" in their messages` : counted;
}

function emptyText(data: Data): string {
  if (data.loading) return 'Loading…';
  return data.search ? 'No session has it in its messages' : 'No sessions';
}

/** The last message of the closed session selected, as the desktop's closed cards show it. */
function usePreview(sessionId: string | null): string {
  const loaded = useLoaded(`preview:${sessionId ?? ''}`, async (link) => {
    if (!sessionId || !link.has('get-session-previews')) return '';
    const preview = fieldsOf(await link.request('get-session-previews', [sessionId]))[sessionId];
    return typeof preview === 'string' ? preview : '';
  });
  return loaded.data ?? '';
}

/** The rows the last message takes at most: more of them would push the list out of sight. */
const PREVIEW_ROWS = 3;

/** The start of a message: its blank lines are left out, and what does not fit in the rows is cut. */
function Preview({ text }: Readonly<{ text: string }>): ReactNode {
  const written = text
    .split('\n')
    .filter((line) => line.trim())
    .join('\n');
  return (
    <box flexShrink={0} maxHeight={PREVIEW_ROWS} overflow="hidden">
      <Message text={written} />
    </box>
  );
}

/** The session the cursor is on: its keys, and its last message when it is closed. */
function useSelected(list: SessionList, data: Data, { inProject, actions }: { inProject: boolean; actions: ReturnType<typeof useActions> }) {
  const [selected, setSelected] = useState<SessionRowItem | null>(null);
  const current = list.rows.find((row) => row.key === selected?.key);
  const session = current?.kind === 'session' ? current.card : null;
  const keys: KeyBinding[] = session ? [{ key: '.', label: 'menu', run: () => actions.menu(session.session) }] : [];
  if (session && inProject) keys.push(...orderKeys(list.rows, session.id, actions.order));
  const preview = usePreview(session && !isRunning(data.facts, session.id) ? session.id : null);
  return { keys, preview, select: setSelected };
}

export function SessionsView({ target, focused }: ViewProps): ReactNode {
  const scope = target.projectId ?? 'all';
  const inProject = !!target.projectId;
  const { navigation } = useShell();
  const { view, ask } = useView(scope, inProject);
  const data = useList(view.showArchived);
  const actions = useActions(data);
  const sessions = inProject ? data.sessions.filter((session) => session.projectId === target.projectId) : data.sessions;
  const list = sessionList(sessions, view, data.facts, { inProject, searchIds: data.search?.ids ?? null, now: data.now });
  const selected = useSelected(list, data, { inProject, actions });
  useKeys(focused, [
    ...keysOf(
      data,
      () => ask(agentChoices(data.sessions)),
      () => navigation.open('sessions.new', inProject ? { projectId: scope } : {}),
    ),
    ...selected.keys,
  ]);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={summary(list, data)} />
      {data.error ? <Message text={`Error: ${data.error}`} tone="danger" /> : null}
      <List
        items={list.rows}
        keyOf={(row) => row.key}
        row={(row) => listRow(row, data.facts, data.now)}
        focused={focused}
        onSelect={selected.select}
        onOpen={(row) => row.kind === 'session' && actions.open(row.card.session)}
        onMenu={(row) => row.kind === 'session' && actions.menu(row.card.session)}
        filterable
        empty={emptyText(data)}
      />
      {selected.preview ? <Preview text={selected.preview} /> : null}
    </box>
  );
}
