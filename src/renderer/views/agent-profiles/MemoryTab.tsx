// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Memory tab: how full the memory is, what its sessions propose, and the entries every new session receives.
import { useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import type { AgentMemory } from '../../../../shared/src/agent-knowledge';
import { Icon } from '../../ui/Icon';
import { PICONS } from '../../ui/icons';
import { changing } from './agent-changes';
import { useAgentMemory, type AgentMemoryList } from './agent-knowledge-reads';
import { ReadState } from './agent-knowledge-state';
import type { AgentTabProps } from './agent-tabs';
import { MemoryEditor, newFields, type MemoryFields } from './MemoryTab-editor';
import { openLearnDialog } from './learn-dialog';
import { MemoryEntry, ProposalEntry } from './MemoryTab-entry';
import { ALL, EVERYWHERE, memoryProjects, memoryRepositories, memoryShown, REPOSITORY, usedPercent } from './MemoryTab-model';
import { repositoryLabel, scopeName, SpaceBar } from './MemoryTab-parts';
import { leaveEditors } from './unsaved-editors';

interface ToolbarProps {
  profileId: string;
  memory: AgentMemoryList;
  filter: string;
  onFilter: (filter: string) => void;
  onAdd: () => void;
}

function Toolbar({ profileId, memory, filter, onFilter, onAdd }: Readonly<ToolbarProps>): ReactElement {
  const projects = memoryProjects(memory.entries).map((id) => ({ id, label: scopeName(id) }));
  const keys = memoryRepositories(memory.entries);
  const repositories = keys.map((key) => ({ id: `${REPOSITORY}${key}`, label: repositoryLabel(key, keys) }));
  const choices = [{ id: ALL, label: 'All' }, { id: EVERYWHERE, label: 'Everywhere' }, ...projects, ...repositories];
  return (
    <div className="agp-toolbar">
      <div className="agp-seg" role="group" aria-label="Show">
        {choices.map((choice) => (
          <button key={choice.id} type="button" aria-pressed={filter === choice.id} data-filter={choice.id} onClick={() => onFilter(choice.id)}>
            {choice.label}
          </button>
        ))}
      </div>
      <span className="ws-flex" />
      <span className="agp-dim" title={`${memory.used.toLocaleString('en-US')} characters`}>
        {usedPercent(memory.used, memory.budget)}% of {memory.budget.toLocaleString('en-US')} characters
      </span>
      <SpaceBar used={memory.used} budget={memory.budget} />
      <button type="button" className="ws-btn ws-btn--sm agp-from-session" onClick={() => openLearnDialog({ mode: 'session', profileId })}>
        From a session…
      </button>
      <button type="button" className="ws-btn ws-btn--sm agp-tidy" onClick={() => openLearnDialog({ mode: 'tidy', profileId })}>
        Tidy up
      </button>
      <button type="button" className="ws-btn ws-btn--sm agp-add" onClick={onAdd}>
        <Icon svg={PICONS.plus(11)} /> Add
      </button>
    </div>
  );
}

function Proposals({ proposals, entries, reload }: Readonly<{ proposals: AgentMemory[]; entries: AgentMemory[]; reload: () => void }>): ReactElement | null {
  if (!proposals.length) return null;
  return (
    <section className="ws-card">
      <div className="ws-card-h">
        <span className="ws-card-title">Proposed by its sessions</span>
        <span className="ws-card-meta">nothing is used until you accept it</span>
      </div>
      {proposals.map((entry) => (
        <ProposalEntry key={entry.id} entry={entry} replaced={entries.find((one) => one.id === entry.replaces)} reload={reload} />
      ))}
    </section>
  );
}

function InUse({ inUse, reload }: Readonly<{ inUse: AgentMemory[]; reload: () => void }>): ReactElement {
  return (
    <section className="ws-card">
      <div className="ws-card-h">
        <span className="ws-card-title">In use</span>
        <span className="ws-card-meta">given to every new session</span>
      </div>
      {inUse.length ? null : <div className="ws-card-text">Nothing to remember here yet. Add writes an entry; its sessions can propose more.</div>}
      {inUse.map((entry) => (
        <MemoryEntry key={entry.id} entry={entry} reload={reload} />
      ))}
      <div className="ws-card-text agp-dim">An entry you remove or change stays as it was in the sessions already open.</div>
    </section>
  );
}

export function MemoryTab({ profile }: Readonly<AgentTabProps>): ReactElement {
  const read = useAgentMemory(profile.id);
  const [filter, setFilter] = useState(ALL);
  const [isAdding, setAdding] = useState(false);
  const { proposals, inUse } = memoryShown(read.data.entries, filter);
  // What the entries cite is looked at as the tab opens; main tells of what changed.
  useEffect(() => {
    void window.api.checkAgentMemory(profile.id);
  }, [profile.id]);
  const add = async (fields: MemoryFields): Promise<boolean> => {
    const made = await changing(() => window.api.addAgentMemory(profile.id, fields));
    if (made) read.reload();
    return !!made;
  };
  return (
    <ReadState read={read}>
      <div className="agp-page">
        <Toolbar profileId={profile.id} memory={read.data} filter={filter} onFilter={(next) => leaveEditors() && setFilter(next)} onAdd={() => setAdding(true)} />
        {isAdding ? (
          <div className="ws-card">
            <MemoryEditor start={newFields(filter)} onSave={add} onClose={() => setAdding(false)} />
          </div>
        ) : null}
        <Proposals proposals={proposals} entries={read.data.entries} reload={read.reload} />
        <InUse inUse={inUse} reload={read.reload} />
      </div>
    </ReadState>
  );
}
