// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Agents & Squads, the desktop's page of the settings: the squads, every agent, those that the repositories share, and
// the JSON files of both. An agent's memory, skills and permissions are on its page.
import { REPOSITORY_WORDS } from '@axiboard/shared/agents-repository';
import { SQUADS_WORDS } from '@axiboard/shared/agents-squads-text';
import { createElement, useState, type ReactNode } from 'react';
import type { ViewProps } from '../../ui/contract';
import { useKeys, useMayLeave, useShell } from '../../ui/hooks';
import { Tabs } from '../../ui/kit';
import { AgentsFiles } from './agents-files';
import { FindLine, findKeys, useFind } from './find-line';
import { ListedAgents } from './listed-agents';
import { Repositories } from './repositories';
import { useSquads } from './roster-data';
import { SquadsList } from './squads-list';

const SECTIONS = ['squads', 'agents', 'repositories', 'files'] as const;
type Section = (typeof SECTIONS)[number];

const NEXT: Readonly<Record<Section, Section>> = { squads: 'agents', agents: 'repositories', repositories: 'files', files: 'squads' };
const BEFORE: Readonly<Record<Section, Section>> = { squads: 'files', agents: 'squads', repositories: 'agents', files: 'repositories' };
const TITLES: Readonly<Record<Section, string>> = { squads: SQUADS_WORDS.squads, agents: SQUADS_WORDS.agents, repositories: REPOSITORY_WORDS.title, files: SQUADS_WORDS.files };
const TABS = SECTIONS.map((id) => ({ id, title: TITLES[id] }));

function Squads({ focused }: Readonly<{ focused: boolean }>): ReactNode {
  const squads = useSquads();
  const find = useFind();
  useKeys(focused && !find.typing, findKeys(find));
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <FindLine find={find} focused={focused} />
      <SquadsList squads={squads} query={find.query} focused={focused && !find.typing} />
    </box>
  );
}

const PAGES: Readonly<Record<Section, (props: Readonly<{ focused: boolean }>) => ReactNode>> = { squads: Squads, agents: ListedAgents, repositories: Repositories, files: AgentsFiles };

export function AgentsSettingsView({ target, focused }: ViewProps): ReactNode {
  const [section, setSection] = useState<Section>(() => SECTIONS.find((one) => one === target.focusOn?.['tab']) ?? 'squads');
  const mayLeave = useMayLeave();
  const { navigation } = useShell();
  // The page says its section, so that coming back to it from another view finds it.
  const go = (next: Section): void =>
    mayLeave(() => {
      setSection(next);
      navigation.follow({ focusOn: { tab: next } });
    });
  useKeys(focused, [
    { key: '[', label: 'section', run: () => go(BEFORE[section]) },
    { key: ']', label: 'section', run: () => go(NEXT[section]) },
  ]);
  const show = (id: string): void => {
    for (const one of SECTIONS.filter((known) => known === id)) go(one);
  };
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Tabs tabs={TABS} active={section} onChange={show} />
      {createElement(PAGES[section], { focused })}
    </box>
  );
}
