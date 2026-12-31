// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Overview: what the agent is, what it runs with, what it has and what it receives at the start of a session.
import { useState, type ReactNode } from 'react';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { Message, Scroll } from '../../ui/kit';
import { useLiveSessions } from '../../ui/live-sessions';
import { attempt } from '../../ui/attempt';
import { ask, CHANGES } from './data';
import { Detail } from './detail';
import { newSessionWith } from './list-actions';
import { cliName, mayStartSessions, plural, runsWith } from './model';
import type { TabProps } from './tab-props';

/** "See the exact text": asks where, then shows what a new session would be told there. */
function useContextText(id: string) {
  const { link, dialogs } = useShell();
  const { projects } = useLiveSessions();
  const [shown, setShown] = useState<{ title: string; text: string } | null>(null);
  const see = (): Promise<boolean> =>
    attempt(dialogs, async () => {
      const open = projects.filter((project) => project.status !== 'done');
      const picked = await dialogs.pick({ title: 'In which project?', choices: [{ id: '', title: 'No project' }, ...open.map((project) => ({ id: project.id, title: project.name }))] });
      if (picked === null) return;
      const context = await ask(link, 'get-agent-context', id, picked || null);
      setShown({ title: `What it receives · ${context.text.length} characters · memory ${context.memoryUsed} of ${context.memoryBudget}`, text: context.text });
    });
  return { shown, see: () => void see(), close: () => setShown(null) };
}

/** Its name of the account, or what "Automatic" does. */
function useAccount(cli: string, dir: string): string {
  const loaded = useLoaded(`account:${dir}`, async (link) => {
    if (cli !== 'claude' || !link.has('get-claude-accounts')) return '';
    const { accounts } = await link.request('get-claude-accounts');
    return accounts.find((account) => account.id === dir)?.label ?? 'Automatic account';
  });
  return loaded.data ?? '';
}

/** The names of its actions and its last sessions. */
function useRecent(id: string) {
  return useLoaded(
    `recent:${id}`,
    async (link) => {
      const [actions, sessions] = await Promise.all([ask(link, 'get-agent-actions', id), ask(link, 'get-agent-sessions', id, 0)]);
      return { actions: actions.map((action) => action.name), sessions: sessions.rows.slice(0, 5) };
    },
    CHANGES,
  );
}

function Facts({ agent, row }: Readonly<Pick<TabProps, 'agent' | 'row'>>): ReactNode {
  const account = useAccount(agent.cli, agent.claudeConfigDir);
  const recent = useRecent(agent.id).data;
  const figures = row?.figures;
  const counted = figures ? [plural(figures.memory, 'memory entry'), plural(figures.proposals, 'proposal'), plural(figures.skills, 'skill'), plural(figures.sessions, 'session'), `${figures.running} running`].join(' · ') : '';
  return (
    <box flexDirection="column" flexShrink={0}>
      <Message text={agent.role || 'No role written.'} tone="text" />
      <Message text={[runsWith(agent), account].filter(Boolean).join(' · ')} />
      <Message text={counted} />
      <Message text={`Actions: ${recent?.actions.join(', ') || 'none'}`} />
      <Message text="Recent sessions" tone="accent" />
      {recent?.sessions.length ? recent.sessions.map((session) => <Message key={session.sessionId} text={`${session.running ? '●' : '·'} ${session.title || 'Untitled'} · ${session.cli ? cliName(session.cli) : ''}`} />) : <Message text="None yet" />}
    </box>
  );
}

export function OverviewTab({ agent, row, focused }: TabProps): ReactNode {
  const { navigation } = useShell();
  const context = useContextText(agent.id);
  useKeys(focused && !context.shown, [{ key: 'x', label: 'see the exact text', run: context.see }, ...(mayStartSessions(agent) ? [{ key: 'return', label: 'new session', run: () => newSessionWith({ navigation }, agent.id) }] : [])]);
  if (context.shown) return <Detail title={context.shown.title} text={context.shown.text} focused={focused} close={context.close} />;
  return (
    <Scroll focused={focused}>
      <Facts agent={agent} row={row} />
      <Message text="x shows the exact text a new session receives" />
    </Scroll>
  );
}
