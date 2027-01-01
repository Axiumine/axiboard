// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page of an agent of the catalog, before it is anybody's: what it is for, the skills it comes with and where each
// was taken from, its instructions, and what can be done with it.
import type { CatalogAgent, CatalogSkill } from '@axiboard/shared/agent-catalog';
import { CATALOG_WORDS, originText } from '@axiboard/shared/agents-catalog-list';
import { filesTitle, fileSize } from '@axiboard/shared/agents-knowledge-skills';
import type { ReactNode } from 'react';
import type { KeyBinding, ViewProps } from '../../ui/contract';
import { useLoaded, useShell } from '../../ui/hooks';
import { State } from '../../ui/kit';
import { useLiveSessions } from '../../ui/live-sessions';
import type { Line } from '../../ui/styled-lines';
import { accepted } from '../../ui/attempt';
import type { Link } from '../../link/link';
import { askFromCatalog, customizeFromCatalog, newSessionFromCatalog, scheduleFromCatalog } from './catalog-actions';
import { ReadPage, type Readable } from './read-page';
import { useCatalog } from './roster-data';

const skillLines = (skill: CatalogSkill): Line[] => [{ text: skill.name, strong: true }, { text: `  ${skill.description}` }, { text: `  ${[originText(skill), skill.files.length ? filesTitle(skill.files.length) : ''].filter(Boolean).join(' · ')}`, tone: 'muted' }];

function linesOf(agent: CatalogAgent, area: string): Line[] {
  const skills: Line[] = agent.skillDetails.length ? agent.skillDetails.flatMap(skillLines) : [{ text: CATALOG_WORDS.noSkills, tone: 'muted' }];
  return [
    { text: `${agent.name} · ${CATALOG_WORDS.chip} · ${area}`, tone: 'accent', strong: true },
    { text: agent.role },
    { text: CATALOG_WORDS.about, tone: 'muted' },
    { text: '' },
    { text: CATALOG_WORDS.skills, tone: 'accent', strong: true },
    ...skills,
    { text: '' },
    { text: CATALOG_WORDS.instructions, tone: 'accent', strong: true },
    { text: `${CATALOG_WORDS.origin}: ${originText(agent)}`, tone: 'muted' },
    { text: agent.instructions },
  ];
}

/** The SKILL.md of each skill and the files beside it, each read when it is asked for. */
function filesOf(link: Link, agent: CatalogAgent): Readable[] {
  return agent.skillDetails.flatMap(({ name, files }): Readable[] => [
    { id: `${name}/`, title: `${name}/SKILL.md`, read: async () => accepted(await link.request('get-catalog-skill', name)).body },
    ...files.map(({ path, size }) => ({ id: `${name}/${path}`, title: `${name}/${path} · ${fileSize(size)}`, read: async () => accepted(await link.request('get-catalog-skill-file', name, path)).text })),
  ]);
}

function useActions(id: string): KeyBinding[] {
  const { link, dialogs, navigation } = useShell();
  const { projects } = useLiveSessions();
  const deps = { link, dialogs, navigation };
  // The keys of an agent's own page.
  return [
    { key: 's', label: 'new session', run: () => void newSessionFromCatalog(deps, id) },
    { key: 'shift+s', label: 'schedule', run: () => void scheduleFromCatalog(deps, id, projects) },
    { key: 'q', label: 'ask', run: () => void askFromCatalog(deps, id) },
    { key: 'c', label: CATALOG_WORDS.customize.toLowerCase(), run: () => void customizeFromCatalog(deps, id) },
  ];
}

function Page({ id, focused }: Readonly<{ id: string; focused: boolean }>): ReactNode {
  const { link } = useShell();
  const loaded = useLoaded(`catalog-agent:${id}`, async (to) => accepted(await to.request('get-catalog-agent', id)));
  const areas = useCatalog().data?.areas ?? [];
  const keys = useActions(id);
  return <State of={loaded}>{(agent) => <ReadPage lines={linesOf(agent, areas.find((one) => one.id === agent.area)?.name ?? agent.area)} files={filesOf(link, agent)} focused={focused} keys={keys} />}</State>;
}

export function CatalogAgentView({ target, focused }: ViewProps): ReactNode {
  // The engine says there is no such agent when none was named.
  const id = String(target.focusOn?.['id']);
  return <Page key={id} id={id} focused={focused} />;
}
