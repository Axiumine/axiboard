// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An agent's page: who it is, and its sections. "[" and "]" or a digit change section.
import type { AgentProfile, AgentProfileRow } from '@axiboard/shared/agent-profile';
import { RESET_WORDS } from '@axiboard/shared/agents-roster-settings';
import { createElement, useState, type ComponentType, type ReactNode } from 'react';
import { present } from '../../../../src/common/present';
import type { KeyBinding, ViewProps } from '../../ui/contract';
import { useKeys, useLoaded, useMayLeave, useShell } from '../../ui/hooks';
import { Prepared, usePrepared } from '../../ui/prepared';
import { Message, State, Tabs } from '../../ui/kit';
import { ActionsTab } from './actions-tab';
import { ask, CHANGES, useAgents } from './data';
import { InstructionsTab } from './instructions-tab';
import { approveAgent, archiveAgent, deleteAgent, duplicateAgent, newSessionWith, resetAgent, type AgentDeps } from './list-actions';
import { MemoryTab } from './memory-tab';
import { mayStartSessions, runsWith } from './model';
import { OverviewTab } from './overview-tab';
import { SessionsTab } from './sessions-tab';
import { SettingsTab } from './settings-tab';
import { SkillsTab } from './skills-tab';
import type { TabProps } from './tab-props';

const SECTIONS: readonly { id: string; title: string; component: ComponentType<TabProps> }[] = [
  { id: 'overview', title: 'Overview', component: OverviewTab },
  { id: 'instructions', title: 'Instructions', component: InstructionsTab },
  { id: 'memory', title: 'Memory', component: MemoryTab },
  { id: 'skills', title: 'Skills', component: SkillsTab },
  { id: 'actions', title: 'Actions', component: ActionsTab },
  { id: 'sessions', title: 'Sessions', component: SessionsTab },
  { id: 'settings', title: 'Settings', component: SettingsTab },
];

/** Duplicate, archive, reset and delete, from a menu. */
async function menu(deps: AgentDeps, agent: AgentProfile): Promise<void> {
  const picked = await deps.dialogs.pick({
    title: agent.name,
    choices: [
      { id: 'duplicate', title: 'Duplicate' },
      { id: 'archive', title: agent.status === 'archived' ? 'Restore' : 'Archive' },
      { id: 'reset', title: RESET_WORDS.button },
      { id: 'delete', title: 'Delete…' },
    ],
  });
  if (picked === 'duplicate') await duplicateAgent(deps, agent.id);
  if (picked === 'archive') await archiveAgent(deps, agent);
  if (picked === 'reset') await resetAgent(deps, agent);
  if (picked === 'delete' && (await deleteAgent(deps, agent))) deps.navigation.open('agents.list', {});
}

/**
 * The section on screen and the keys that change it; leaving one that holds what is not saved asks first. It opens on the
 * one a notification asked for.
 */
function useSection(focused: boolean, asked: string | undefined) {
  const [section, setSection] = useState(() => SECTIONS.find((one) => one.id === asked)?.id ?? 'overview');
  const mayLeave = useMayLeave();
  const go = (id: string | undefined): void => {
    if (id && id !== section) mayLeave(() => setSection(id));
  };
  const step = (by: number): void => {
    const at = SECTIONS.findIndex((one) => one.id === section);
    go(SECTIONS[(at + by + SECTIONS.length) % SECTIONS.length]?.id);
  };
  useKeys(focused, [{ key: '[', label: 'section', run: () => step(-1) }, { key: ']', label: 'section', run: () => step(1) }, ...SECTIONS.map((one, at): KeyBinding => ({ key: String(at + 1), run: () => go(one.id) }))]);
  return { section, go };
}

function Header({ agent, row }: Readonly<{ agent: AgentProfile; row: AgentProfileRow | undefined }>): ReactNode {
  const state = row?.figures.running ? 'Working' : 'Ready';
  return (
    <box flexDirection="column" flexShrink={0}>
      <Message text={`${agent.name} · ${agent.status === 'archived' ? 'Archived' : state} · ${runsWith(agent)}`} tone="accent" />
      {agent.approved ? null : <Message text="Not approved yet: it does not start. Read its instructions and settings, then press y." tone="warning" />}
    </box>
  );
}

function Page({ agent, row, focused, reload, tab }: Readonly<TabProps & { tab: string | undefined }>): ReactNode {
  const { link, dialogs, navigation } = useShell();
  const deps: AgentDeps = { link, dialogs, navigation, reload };
  const { section, go } = useSection(focused, tab);
  // Its sessions may start once approved: "y" and then Enter, for the agent as it is on screen.
  const approving = usePrepared(JSON.stringify(agent), focused);
  const approval: KeyBinding[] = agent.approved ? [] : [{ key: 'y', label: 'approve', run: () => approving.prepare('Approve this agent?', () => void approveAgent(deps, agent.id)) }];
  const starts: KeyBinding[] = mayStartSessions(agent) ? [{ key: 's', label: 'new session', run: () => newSessionWith(deps, agent.id) }] : [];
  useKeys(focused, [...starts, { key: 'o', label: 'more', run: () => void menu(deps, agent) }, ...approval]);
  const Section = present(
    SECTIONS.find((one) => one.id === section),
    section,
  ).component;
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Header agent={agent} row={row} />
      <Prepared yes={approving} />
      <Tabs tabs={SECTIONS} active={section} onChange={go} />
      {createElement(Section, { agent, row, focused, reload })}
    </box>
  );
}

function Loaded({ id, focused, tab }: Readonly<{ id: string; focused: boolean; tab: string | undefined }>): ReactNode {
  const agents = useAgents();
  const profile = useLoaded(`agent:${id}`, (link) => ask(link, 'get-agent-profile', id), CHANGES);
  const reload = (): void => {
    profile.reload();
    agents.reload();
  };
  return <State of={profile}>{(agent) => (agent ? <Page agent={agent} row={agents.data?.find((one) => one.id === id)} focused={focused} reload={reload} tab={tab} /> : <Message text="That agent is no longer there" />)}</State>;
}

export function AgentView({ target, focused }: ViewProps): ReactNode {
  const id = target.focusOn?.['id'] ?? '';
  return <Loaded key={id} id={id} focused={focused} tab={target.focusOn?.['tab']} />;
}
