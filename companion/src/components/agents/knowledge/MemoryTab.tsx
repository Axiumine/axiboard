// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Memory tab: how full the memory is, what its sessions propose, and the entries every new session receives.

import { useEffect, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';

import { askAgents, readAgentsAgain, useAgentRead } from '@/agents/api';
import { useProjectNames } from '@/agents/knowledge/hooks';
import { openLearn } from '@/agents/routes';
import type { AgentTabProps } from '@/agents/tabs';
import { SelectRow } from '@/components/form';
import { usePullRefresh } from '@/components/PullRefresh';
import { Section } from '@/components/project/Section';
import { useCapability } from '@/store/connection';
import type { AgentMemory } from '@axiboard/shared/agent-knowledge';
import { ALL, EVERYWHERE, fieldsOfEntry, MEMORY_WORDS, memoryProjects, memoryRepositories, memoryShown, newFields, REPOSITORY, repositoryLabel, scopeLabel, usedPercent, type MemoryFields } from '@axiboard/shared/agents-knowledge-memory';
import { MemoryEditorSheet } from './MemoryEditorSheet';
import { MemoryEntry, ProposalEntry } from './MemoryEntry';
import { MemoryMoveSheet } from './MemoryMoveSheet';
import { Actions, ReadState, styles } from './parts';

/** What is open over the list. */
type Open = { kind: 'edit'; id: string | null; start: MemoryFields } | { kind: 'move'; entry: AgentMemory } | null;

/** What the entries cite is looked at as the tab opens; the computer tells of what changed. A failure says nothing, as on the computer. */
function useCheck(profileId: string) {
  const can = useCapability('check-agent-memory');
  useEffect(() => {
    if (can) void askAgents('check-agent-memory', [profileId]).then(readAgentsAgain, () => {});
  }, [can, profileId]);
}

type Memory = { entries: AgentMemory[]; used: number; budget: number };

function Head({ profileId, memory, filter, onFilter, onAdd }: { profileId: string; memory: Memory; filter: string; onFilter: (filter: string) => void; onAdd: () => void }) {
  const { nameOf } = useProjectNames();
  const canLearn = useCapability('prepare-agent-learn');
  const keys = memoryRepositories(memory.entries);
  const choices = [{ key: ALL, label: 'All' }, { key: EVERYWHERE, label: 'Everywhere' }, ...memoryProjects(memory.entries).map((id) => ({ key: id, label: scopeLabel(id, nameOf(id)) })), ...keys.map((key) => ({ key: `${REPOSITORY}${key}`, label: repositoryLabel(key, keys) }))];
  const percent = usedPercent(memory.used, memory.budget);
  const space = `${percent}% of ${memory.budget.toLocaleString('en-US')} characters`;
  return (
    <View style={styles.head}>
      <SelectRow title="Show" choices={choices} selected={filter} onSelect={onFilter} />
      <Text style={styles.note}>{space}</Text>
      <View style={styles.bar} accessibilityRole="progressbar" accessibilityLabel="Memory space used" accessibilityValue={{ min: 0, max: memory.budget, now: Math.min(memory.used, memory.budget) }}>
        <View style={[styles.fill, { width: `${percent}%` }]} />
      </View>
      <Actions items={[canLearn && { label: 'From a session…', onPress: () => openLearn({ mode: 'session', profileId }) }, canLearn && { label: 'Tidy up', onPress: () => openLearn({ mode: 'tidy', profileId }) }, { label: 'Add', name: 'Add a memory', onPress: onAdd }]} />
    </View>
  );
}

function Lists({ memory, filter, onOpen }: { memory: Memory; filter: string; onOpen: (open: Open) => void }) {
  const { proposals, inUse } = memoryShown(memory.entries, filter);
  const edit = (entry: AgentMemory) => onOpen({ kind: 'edit', id: entry.id, start: fieldsOfEntry(entry) });
  return (
    <>
      {proposals.length ? (
        <Section title={MEMORY_WORDS.proposals}>
          <Text style={styles.note}>{MEMORY_WORDS.proposalsMeta}</Text>
          {proposals.map((entry) => (
            <ProposalEntry key={entry.id} entry={entry} replaced={memory.entries.find((one) => one.id === entry.replaces)} onEdit={() => edit(entry)} />
          ))}
        </Section>
      ) : null}
      <Section title={MEMORY_WORDS.inUse}>
        <Text style={styles.note}>{MEMORY_WORDS.inUseMeta}</Text>
        {inUse.length ? null : <Text style={[styles.text, styles.item]}>{MEMORY_WORDS.empty}</Text>}
        {inUse.map((entry) => (
          <MemoryEntry key={entry.id} entry={entry} onEdit={() => edit(entry)} onMove={() => onOpen({ kind: 'move', entry })} />
        ))}
        <Text style={[styles.note, styles.item]}>{MEMORY_WORDS.kept}</Text>
      </Section>
    </>
  );
}

export function MemoryTab({ profile }: AgentTabProps) {
  const read = useAgentRead('get-agent-memory', [profile.id]);
  const [filter, setFilter] = useState(ALL);
  const [open, setOpen] = useState<Open>(null);
  const pull = usePullRefresh(() => read.reload());
  useCheck(profile.id);
  const close = () => setOpen(null);
  const memory = read.data;
  return (
    <ScrollView contentContainerStyle={styles.content} refreshControl={pull}>
      <ReadState read={read}>
        {memory ? (
          <>
            <Head profileId={profile.id} memory={memory} filter={filter} onFilter={setFilter} onAdd={() => setOpen({ kind: 'edit', id: null, start: newFields(filter) })} />
            <Lists memory={memory} filter={filter} onOpen={setOpen} />
          </>
        ) : null}
      </ReadState>
      {open?.kind === 'edit' ? <MemoryEditorSheet profileId={profile.id} id={open.id} start={open.start} onClose={close} /> : null}
      {open?.kind === 'move' ? <MemoryMoveSheet entry={open.entry} onClose={close} /> : null}
    </ScrollView>
  );
}
