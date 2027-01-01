// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Memory: what is given to its sessions, and what they propose to remember. Nothing proposed is used until approved.
import type { AgentMemory } from '@axiboard/shared/agent-knowledge';
import { useState, type ReactNode } from 'react';
import type { KeyBinding } from '../../ui/contract';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { List, Message, State } from '../../ui/kit';
import { useLiveSessions } from '../../ui/live-sessions';
import { usePrepared, type Yes } from '../../ui/prepared';
import { ask, CHANGES } from './data';
import { Detail } from './detail';
import { addMemory, decideMemory, editMemory, pinMemory, removeMemory } from './memory-actions';
import { memoryRow, memoryText, proposalsFirst } from './memory-model';
import type { TabProps } from './tab-props';

type Deps = Parameters<typeof editMemory>[0];

function entryKeys(deps: Deps, entry: AgentMemory, read: () => void): KeyBinding[] {
  if (entry.state === 'proposed') return [{ key: 'return', label: 'read and decide', run: read }];
  return [
    { key: 'e', label: 'edit', run: () => void editMemory(deps, entry) },
    { key: 'p', label: entry.pinned ? 'unpin' : 'pin', run: () => void pinMemory(deps, entry) },
    { key: 'delete', label: 'delete', run: () => void removeMemory(deps, entry) },
    { key: 'return', label: 'read', run: read },
  ];
}

function decideKeys(deps: Deps, entry: AgentMemory, { close, prepared }: { close: () => void; prepared: Yes }): KeyBinding[] {
  if (entry.state !== 'proposed') return [];
  const decide = (accept: boolean) => (): void => void decideMemory(deps, entry, accept).then(close);
  return [
    // It is given to sessions: "a" and then Enter.
    { key: 'a', label: 'accept', run: () => prepared.prepare('Accept this memory?', decide(true)) },
    { key: 'r', label: 'reject', run: decide(false) },
  ];
}

interface Memory {
  readonly entries: readonly AgentMemory[];
  readonly used: number;
  readonly budget: number;
}

function Entries({ memory, deps, agentId, focused }: Readonly<{ memory: Memory; deps: Deps; agentId: string; focused: boolean }>): ReactNode {
  const { projects } = useLiveSessions();
  const [selected, setSelected] = useState<string | null>(null);
  const [reading, setReading] = useState<string | null>(null);
  const names = new Map(projects.map((project) => [project.id, project.name]));
  const entries = proposalsFirst(memory.entries);
  const current = entries.find((one) => one.id === selected) ?? entries[0];
  const read = entries.find((one) => one.id === reading);
  const prepared = usePrepared(read ? `${read.id}\n${read.text}` : '', focused && read !== undefined);
  const add: KeyBinding = { key: 'n', label: 'new', run: () => void addMemory(deps, agentId, projects) };
  useKeys(focused && !read, [add, ...(current ? entryKeys(deps, current, () => setReading(current.id)) : [])]);
  const close = (): void => setReading(null);
  if (read) return <Detail title={read.state === 'proposed' ? 'Proposed: not used until you accept it' : 'Memory'} text={memoryText(read, entries)} focused={focused} close={close} keys={decideKeys(deps, read, { close, prepared })} prepared={prepared} />;
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={`${memory.used} of ${memory.budget} characters are given to a new session`} />
      {/* Enter is one of the entry's keys above. */}
      <List items={entries} keyOf={(entry) => entry.id} row={(entry) => memoryRow(entry, entries, names)} focused={focused} onSelect={(entry) => setSelected(entry.id)} filterable empty="No memories. n writes one." />
    </box>
  );
}

export function MemoryTab({ agent, focused, reload }: TabProps): ReactNode {
  const { link, dialogs } = useShell();
  const loaded = useLoaded(`memory:${agent.id}`, (engine) => ask(engine, 'get-agent-memory', agent.id), CHANGES);
  const deps: Deps = {
    link,
    dialogs,
    reload: () => {
      loaded.reload();
      reload();
    },
  };
  return <State of={loaded}>{(memory) => <Entries memory={memory} deps={deps} agentId={agent.id} focused={focused} />}</State>;
}
