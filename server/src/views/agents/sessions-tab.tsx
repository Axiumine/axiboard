// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Sessions: those the agent ran, the latest first.
import type { AgentSessionRow } from '@axiboard/shared/agent-profile';
import { relativeTime } from '@axiboard/shared/session-rows';
import { useEffect, useState, type ReactNode } from 'react';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { List, Message, State, type ListRow } from '../../ui/kit';
import { useLiveSessions } from '../../ui/live-sessions';
import type { Link } from '../../link/link';
import { ask, CHANGES } from './data';
import { cliName } from './model';
import type { TabProps } from './tab-props';

const HOW: Readonly<Record<string, string>> = { started: 'started by you', asked: 'asked from a session', called: 'asked by a session', scheduled: 'schedule' };

/** At least `want` of them, read a page at a time. */
async function readSessions(link: Link, id: string, want: number): Promise<{ rows: AgentSessionRow[]; total: number }> {
  let page = await ask(link, 'get-agent-sessions', id, 0);
  const rows = [...page.rows];
  while (rows.length < want && rows.length < page.total && page.rows.length) {
    page = await ask(link, 'get-agent-sessions', id, rows.length);
    rows.push(...page.rows);
  }
  return { rows, total: page.total };
}

function sessionRow(session: AgentSessionRow, projects: ReadonlyMap<string, string>): ListRow {
  const detail = [projects.get(session.projectId ?? ''), session.cli ? cliName(session.cli) : '', HOW[session.how], relativeTime(session.startedAt, Date.now())].filter(Boolean).join(' · ');
  const title = session.title || 'Untitled';
  if (session.attention) return { title, detail, mark: '!', tone: 'warning' };
  return { title, detail, mark: session.running ? '●' : '·', tone: session.running ? 'ok' : 'muted' };
}

export function SessionsTab({ agent, focused }: TabProps): ReactNode {
  const { navigation } = useShell();
  const { projects } = useLiveSessions();
  const [want, setWant] = useState(1);
  const loaded = useLoaded(`sessions:${agent.id}`, (link) => readSessions(link, agent.id, want), [...CHANGES, 'projects-changed']);
  const names = new Map(projects.map((project) => [project.id, project.name]));
  const data = loaded.data;
  const more = !!data && data.rows.length < data.total;
  const next = (): void => setWant((data?.rows.length ?? 0) + 1);
  const { reload } = loaded;
  // Read again once the larger number is in.
  useEffect(() => {
    if (want > 1) reload();
  }, [want, reload]);
  useKeys(focused, more ? [{ key: 'm', label: 'more', run: next }] : []);
  const open = (session: AgentSessionRow): void => navigation.open(session.running ? 'terminal.live' : 'sessions.chat', { sessionId: session.sessionId });
  return (
    <State of={loaded}>
      {({ rows, total }) => (
        <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
          <Message text={`${rows.length} of ${total} sessions`} />
          <List items={rows} keyOf={(session) => session.sessionId} row={(session) => sessionRow(session, names)} focused={focused} onOpen={open} filterable empty="No sessions yet." />
        </box>
      )}
    </State>
  );
}
