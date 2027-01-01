// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Sessions: the results of each version of the instructions, then those the agent ran, the latest first.
import type { AgentSessionRow } from '@axiboard/shared/agent-profile';
import { useEffect, useState, type ReactNode } from 'react';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { List, Message, State } from '../../ui/kit';
import { useLiveSessions } from '../../ui/live-sessions';
import type { Link } from '../../link/link';
import { ask, CHANGES } from './data';
import { sessionNamer } from './reads';
import { Results } from './results';
import { sessionRow } from './session-words';
import type { TabProps } from './tab-props';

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

export function SessionsTab({ agent, focused }: TabProps): ReactNode {
  const { navigation } = useShell();
  const store = useLiveSessions();
  const [want, setWant] = useState(1);
  const [all, setAll] = useState(false);
  const loaded = useLoaded(`sessions:${agent.id}`, (link) => readSessions(link, agent.id, want), [...CHANGES, 'projects-changed']);
  const names = { projects: new Map(store.projects.map((project) => [project.id, project.name])), session: sessionNamer(store) };
  const data = loaded.data;
  const { reload } = loaded;
  // Read again once the larger number is in.
  useEffect(() => {
    if (want > 1) reload();
  }, [want, reload]);
  useKeys(focused, data && data.rows.length < data.total ? [{ key: 'm', label: 'more', run: () => setWant(data.rows.length + 1) }] : []);
  const open = (session: AgentSessionRow): void => navigation.open(session.running ? 'terminal.live' : 'sessions.chat', { sessionId: session.sessionId });
  return (
    <State of={loaded}>
      {({ rows, total }) => (
        <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
          <Results id={agent.id} focused={focused} all={all} onAll={setAll} />
          {all ? null : <Message text={`${rows.length} of ${total} sessions`} />}
          {all ? null : <List items={rows} keyOf={(session) => session.sessionId} row={(session) => sessionRow(session, names)} focused={focused} onOpen={open} filterable empty="No sessions yet." />}
        </box>
      )}
    </State>
  );
}
