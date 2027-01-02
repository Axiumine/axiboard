// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An agent's page: who it is, and its sections. "[" and "]" or a digit change section.
import type { AgentProfile, AgentProfileRow } from '@axiboard/shared/agent-profile';
import { REPOSITORY_WORDS } from '@axiboard/shared/agents-repository';
import { RESET_WORDS } from '@axiboard/shared/agents-roster-settings';
import { createElement, useEffect, useRef, useState, type ComponentType, type ReactNode } from 'react';
import { present } from '../../../../src/common/present';
import type { KeyBinding, ViewProps } from '../../ui/contract';
import { useKeys, useLoaded, useMayLeave, useShell } from '../../ui/hooks';
import { Message, State, Tabs } from '../../ui/kit';
import { useLiveSessions } from '../../ui/live-sessions';
import { useStore } from '../../ui/store';
import { ActionsTab } from './actions-tab';
import { ask, CHANGES, useAgents } from './data';
import { InstructionsTab } from './instructions-tab';
import { archiveAgent, deleteAgent, duplicateAgent, newSessionWith, resetAgent, type AgentDeps } from './list-actions';
import { MemoryTab } from './memory-tab';
import { mayStartSessions } from './model';
import { OverviewTab } from './overview-tab';
import { approve, HAND_OVER_CHOICE, handOverTo, scheduleAgent } from './page-actions';
import { PageHeader } from './page-header';
import { shareInRepository } from './repository';
import { SessionsTab } from './sessions-tab';
import { SettingsTab } from './settings-tab';
import { SkillsTab } from './skills-tab';
import type { TabProps } from './tab-props';
import { waitingTrial } from './trial-pending';
import { TrialsTab } from './trials-tab';

type Figure = 'memory' | 'skills' | 'actions' | 'sessions';

const SECTIONS: readonly { id: string; title: string; component: ComponentType<TabProps>; figure?: Figure }[] = [
  { id: 'overview', title: 'Overview', component: OverviewTab },
  { id: 'instructions', title: 'Instructions', component: InstructionsTab },
  { id: 'memory', title: 'Memory', component: MemoryTab, figure: 'memory' },
  { id: 'skills', title: 'Skills', component: SkillsTab, figure: 'skills' },
  { id: 'actions', title: 'Actions', component: ActionsTab, figure: 'actions' },
  { id: 'trials', title: 'Trials', component: TrialsTab },
  { id: 'sessions', title: 'Sessions', component: SessionsTab, figure: 'sessions' },
  { id: 'settings', title: 'Settings', component: SettingsTab },
];

/** The sections with how many each has, as the desktop's tabs. */
function tabsOf(row: AgentProfileRow | undefined): { id: string; title: string }[] {
  return SECTIONS.map(({ id, title, figure }) => {
    const count = figure && row?.figures[figure];
    return { id, title: count ? `${title} ${count}` : title };
  });
}

async function remove(deps: AgentDeps, agent: AgentProfile): Promise<void> {
  if (await deleteAgent(deps, agent)) deps.navigation.open('agents.list', {});
}

/** Schedule, hand over tonight, duplicate, export, share, archive, reset and delete, from a menu. */
async function menu(deps: AgentDeps, agent: AgentProfile, schedule: () => void): Promise<void> {
  const items: readonly { id: string; title: string; run: () => unknown }[] = [
    { id: 'schedule', title: 'Schedule…', run: schedule },
    { ...HAND_OVER_CHOICE, run: () => handOverTo(deps, agent) },
    { id: 'duplicate', title: 'Duplicate', run: () => duplicateAgent(deps, agent.id) },
    { id: 'export', title: 'Export…', run: () => deps.navigation.open('agents.export', { focusOn: { id: agent.id, name: agent.name } }) },
    { id: 'share', title: REPOSITORY_WORDS.share, run: () => shareInRepository(deps.navigation, { what: 'agent', id: agent.id, name: agent.name }) },
    { id: 'archive', title: agent.status === 'archived' ? 'Unarchive' : 'Archive', run: () => archiveAgent(deps, agent) },
    { id: 'reset', title: RESET_WORDS.button, run: () => resetAgent(deps, agent) },
    { id: 'delete', title: 'Delete…', run: () => remove(deps, agent) },
  ];
  const picked = await deps.dialogs.pick({ title: agent.name, choices: items.map(({ id, title }) => ({ id, title })) });
  await items.find(({ id }) => id === picked)?.run();
}

const sectionOf = (asked: string | undefined): string | undefined => SECTIONS.find((one) => one.id === asked)?.id;

/**
 * The section on screen and the keys that change it; leaving one that holds what is not saved asks first. It opens on the
 * one a notification asked for, and goes to one asked for later. While a difference is on screen "[" and "]" are its own.
 */
function useSection(focused: boolean, asked: string | undefined, diffing: boolean) {
  const [section, setSection] = useState(() => sectionOf(asked) ?? 'overview');
  const mayLeave = useMayLeave();
  const go = (id: string | undefined): void => {
    if (id && id !== section) mayLeave(() => setSection(id));
  };
  const latest = useRef(go);
  latest.current = go;
  useEffect(() => latest.current(sectionOf(asked)), [asked]);
  const step = (by: number): void => {
    const at = SECTIONS.findIndex((one) => one.id === section);
    go(SECTIONS[(at + by + SECTIONS.length) % SECTIONS.length]?.id);
  };
  const brackets: KeyBinding[] = diffing
    ? []
    : [
        { key: '[', label: 'section', run: () => step(-1) },
        { key: ']', label: 'section', run: () => step(1) },
      ];
  useKeys(focused, [...brackets, ...SECTIONS.map((one, at): KeyBinding => ({ key: String(at + 1), run: () => go(one.id) }))]);
  return { section, go };
}

/** A trial filled in from work that was turned down brings the page to its trials. */
function useWaitingTrial(agentId: string, go: (section: string) => void): void {
  const waiting = useStore(waitingTrial)?.agentId === agentId;
  const latest = useRef(go);
  latest.current = go;
  useEffect(() => {
    if (waiting) latest.current('trials');
  }, [waiting]);
}

type PageProps = Pick<TabProps, 'agent' | 'row' | 'focused' | 'reload'> & { readonly tab: string | undefined };

function Page({ agent, row, focused, reload, tab }: PageProps): ReactNode {
  const { link, dialogs, navigation } = useShell();
  const deps: AgentDeps = { link, dialogs, navigation, reload };
  const [diffing, setDiffing] = useState(false);
  const { section, go } = useSection(focused, tab, diffing);
  useWaitingTrial(agent.id, go);
  const { projects } = useLiveSessions();
  const schedule = (): void => void scheduleAgent({ dialogs, navigation }, agent, projects);
  const approval: KeyBinding[] = agent.approved ? [] : [{ key: 'y', label: 'approve', run: () => void approve(deps, agent) }];
  // Ask and a new session are for an agent that can start one.
  const starts: KeyBinding[] = mayStartSessions(agent)
    ? [
        { key: 's', label: 'new session', run: () => newSessionWith(deps, agent.id) },
        { key: 'shift+s', label: 'schedule', run: schedule },
        { key: 'q', label: 'ask', run: () => navigation.open('agents.ask', { focusOn: { agent: agent.id } }) },
      ]
    : [];
  useKeys(focused, [...starts, { key: 'o', label: 'more', run: () => void menu(deps, agent, schedule) }, ...approval]);
  const Section = present(
    SECTIONS.find((one) => one.id === section),
    section,
  ).component;
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <PageHeader agent={agent} row={row} />
      <Tabs tabs={tabsOf(row)} active={section} onChange={go} />
      {createElement(Section, { agent, row, focused, reload, go, onDiff: setDiffing })}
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
