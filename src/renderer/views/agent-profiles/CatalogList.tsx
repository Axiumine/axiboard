// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Catalog list of the Agents tab: the user's own agents that never worked, then the ready ones by area. An area is
// closed until it is opened, or a search finds something in it.
import type { MouseEvent, KeyboardEvent, ReactElement } from 'react';
import { catalogRef, type CatalogAgentRow } from '../../../../shared/src/agent-catalog';
import type { AgentProfileRow } from '../../../../shared/src/agent-profile';
import { OWN_SECTION, type CatalogSection } from '../../../../shared/src/agents-catalog-list';
import { useValue } from '../../state/useStore';
import { Icon } from '../../ui/Icon';
import { PICONS } from '../../ui/icons';
import { AgentMark } from './agent-look';
import { AgentEntry } from './AgentRow';
import { openAgentPage } from './agents-page';
import { newSessionFromCatalog } from './catalog-actions';
import { isPicked, openAreas, toggleArea } from './catalog-state';
import type { Drawers } from './drawers';

const onEnter = (run: () => void) => (event: KeyboardEvent) => {
  if (event.target !== event.currentTarget || (event.key !== 'Enter' && event.key !== ' ')) return;
  event.preventDefault();
  run();
};

function CatalogRow({ agent, isSelected }: Readonly<{ agent: CatalogAgentRow; isSelected: boolean }>): ReactElement {
  const open = (): void => openAgentPage(catalogRef(agent.id));
  const start = (event: MouseEvent): void => {
    event.stopPropagation();
    newSessionFromCatalog(agent, event.currentTarget);
  };
  return (
    <div className={`proj-row agp-row agp-catalog-row${isSelected ? ' selected' : ''}`} data-catalog-id={agent.id} role="button" tabIndex={0} title={agent.role} onClick={open} onKeyDown={onEnter(open)}>
      <AgentMark icon={agent.icon} color={agent.color} size={28} />
      <span className="proj-text">
        <span className="proj-name-line">
          <span className="proj-name">{agent.name}</span>
        </span>
        <span className="proj-sub">{agent.role}</span>
      </span>
      <span className="proj-side agp-side">
        <button type="button" className="agp-new" title={`New session with ${agent.name}`} aria-label={`New session with ${agent.name}`} onClick={start}>
          <Icon svg={PICONS.plus(12)} />
        </button>
      </span>
    </div>
  );
}

interface ListProps {
  sections: readonly CatalogSection<AgentProfileRow>[];
  selected: string | null;
  drawers: Drawers;
  isSearching: boolean;
}

function Area({ section, selected, drawers, isSearching }: Readonly<Omit<ListProps, 'sections'> & { section: CatalogSection<AgentProfileRow> }>): ReactElement {
  const { id, name, entries } = section;
  // The user's own are few, and the first thing they look for.
  const isOpen = useValue(openAreas).has(id) !== (id === OWN_SECTION);
  const shows = isOpen || isSearching;
  return (
    <>
      <button type="button" className={`proj-section proj-section--toggle agp-area-head${shows ? ' open' : ''}`} data-area={id} aria-expanded={shows} onClick={() => toggleArea(id)}>
        <Icon svg={PICONS.chevronRight(10)} />
        {name} <span className="pane-sec-count">{entries.length}</span>
      </button>
      {shows ? entries.map(({ agent, row }) => (row ? <AgentEntry key={row.id} agent={row} isSelected={isPicked(selected, row)} isOpen={drawers.isOpen(row.id)} onToggle={() => drawers.toggle(row.id)} /> : <CatalogRow key={agent.id} agent={agent} isSelected={selected === catalogRef(agent.id)} />)) : null}
    </>
  );
}

export function CatalogList({ sections, ...shared }: Readonly<ListProps>): ReactElement {
  return (
    <>
      {sections.map((section) => (
        <Area key={section.id} section={section} {...shared} />
      ))}
    </>
  );
}
