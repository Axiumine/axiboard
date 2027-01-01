// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Agents & Squads, the desktop's page of the settings: the squads, every agent, and the JSON files of both. An agent's
// memory, skills and permissions are on its page.
import { SQUADS_WORDS } from '@axiboard/shared/agents-squads-text';
import { createElement, useState, type ReactNode } from 'react';
import type { ViewProps } from '../../ui/contract';
import { useKeys, useMayLeave } from '../../ui/hooks';
import { Tabs } from '../../ui/kit';
import { AgentsFiles } from './agents-files';
import { FindLine, findKeys, useFind } from './find-line';
import { ListedAgents } from './listed-agents';
import { useSquads } from './roster-data';
import { SquadsList } from './squads-list';

const SECTIONS = ['squads', 'agents', 'files'] as const;
type Section = (typeof SECTIONS)[number];

const NEXT: Readonly<Record<Section, Section>> = { squads: 'agents', agents: 'files', files: 'squads' };
const BEFORE: Readonly<Record<Section, Section>> = { squads: 'files', agents: 'squads', files: 'agents' };
const TABS = SECTIONS.map((id) => ({ id, title: SQUADS_WORDS[id] }));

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

const PAGES: Readonly<Record<Section, (props: Readonly<{ focused: boolean }>) => ReactNode>> = { squads: Squads, agents: ListedAgents, files: AgentsFiles };

export function AgentsSettingsView({ target, focused }: ViewProps): ReactNode {
  const [section, setSection] = useState<Section>(() => SECTIONS.find((one) => one === target.focusOn?.['tab']) ?? 'squads');
  const mayLeave = useMayLeave();
  const go = (next: Section): void => mayLeave(() => setSection(next));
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
