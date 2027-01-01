// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Memory: what is given to its sessions, and what they propose to remember. Nothing proposed is used until approved.
// What the entries cite is looked at as the section opens.
import type { AgentMemory } from '@axiboard/shared/agent-knowledge';
import { ALL, fieldsOfEntry, memoryShown, newFields, usedPercent, type MemoryFields } from '@axiboard/shared/agents-knowledge-memory';
import { useEffect, useState, type ReactNode } from 'react';
import type { KeyBinding } from '../../ui/contract';
import { useKeys, useShell } from '../../ui/hooks';
import { List, State, type ListRow } from '../../ui/kit';
import { Bar } from '../../ui/bar';
import { useLiveSessions } from '../../ui/live-sessions';
import { request } from './data';
import { Detail } from './detail';
import { useLearnKeys } from './learn-keys';
import { decideMemory, pinMemory, removeMemory, saveMemory, verifyMemory, type MemoryDeps } from './memory-actions';
import { MemoryForm } from './memory-form';
import { filterChoices, memoryItems, memoryRow, memoryText, type MemoryItem, type MemoryNames } from './memory-model';
import { MemoryMove } from './memory-move';
import { sessionNamer, useMemory, useOpenSession } from './reads';
import type { TabProps } from './tab-props';

type Open = { readonly kind: 'read'; readonly id: string } | { readonly kind: 'write'; readonly start: MemoryFields; readonly entry?: AgentMemory } | { readonly kind: 'move'; readonly entry: AgentMemory } | null;

interface Acts {
  readonly deps: MemoryDeps;
  readonly open: (next: Open) => void;
  readonly visit: (sessionId: string) => void;
}

const nothing = (): undefined => undefined;

const edit = (entry: AgentMemory): Open => ({ kind: 'write', start: fieldsOfEntry(entry), entry });

function sourceKeys({ visit }: Acts, entry: AgentMemory): KeyBinding[] {
  const id = entry.sourceSessionId;
  return id ? [{ key: 'w', label: 'its session', run: () => visit(id) }] : [];
}

function entryKeys(acts: Acts, entry: AgentMemory): KeyBinding[] {
  const { deps, open } = acts;
  const read: KeyBinding = { key: 'return', label: entry.state === 'proposed' ? 'read and decide' : 'read', run: () => open({ kind: 'read', id: entry.id }) };
  const change: KeyBinding[] = entry.removes ? [] : [{ key: 'e', label: 'edit', run: () => open(edit(entry)) }];
  if (entry.state === 'proposed') return [read, ...change, ...sourceKeys(acts, entry)];
  const verify: KeyBinding[] = entry.stale ? [{ key: 'v', label: 'verify', run: () => void verifyMemory(deps, entry) }] : [];
  return [
    read,
    ...change,
    { key: 'p', label: entry.pinned ? 'unpin' : 'pin', run: () => void pinMemory(deps, entry) },
    { key: 'delete', label: 'delete', run: () => void removeMemory(deps, entry) },
    ...verify,
    { key: 'm', label: 'move to the repository', run: () => open({ kind: 'move', entry }) },
    ...sourceKeys(acts, entry),
  ];
}

interface ReadProps {
  readonly acts: Acts;
  readonly entry: AgentMemory;
  readonly text: string;
  readonly focused: boolean;
}

/** One entry read whole; a proposal is accepted, changed or rejected here. */
function Read({ acts, entry, text, focused }: ReadProps): ReactNode {
  const close = (): void => acts.open(null);
  const answer = async (accept: boolean): Promise<void> => {
    if (await decideMemory(acts.deps, entry, accept)) close();
  };
  const decide = (accept: boolean) => (): void => void answer(accept);
  const change: KeyBinding[] = entry.removes ? [] : [{ key: 'e', label: 'edit', run: () => acts.open(edit(entry)) }];
  const proposal: KeyBinding[] = entry.state === 'proposed' ? [{ key: 'a', label: 'accept', run: decide(true) }, { key: 'r', label: 'reject', run: decide(false) }, ...change] : [];
  return <Detail title={entry.state === 'proposed' ? 'Proposed: not used until you accept it' : 'Memory'} text={text} focused={focused} close={close} keys={[...proposal, ...sourceKeys(acts, entry)]} />;
}

interface Memory {
  readonly entries: readonly AgentMemory[];
  readonly used: number;
  readonly budget: number;
}

interface EntriesProps extends Pick<TabProps, 'agent' | 'focused' | 'onDiff'> {
  readonly memory: Memory;
  readonly deps: MemoryDeps;
}

/** What is open over the list: nothing when the entry it was of is gone. */
function Opened({ shown, names, acts, ...props }: EntriesProps & { readonly shown: NonNullable<Open>; readonly names: MemoryNames; readonly acts: Acts }): ReactNode {
  const { agent, focused, onDiff, memory, deps } = props;
  const close = (): void => acts.open(null);
  if (shown.kind === 'move') return <MemoryMove entry={shown.entry} focused={focused} reload={deps.reload} onDiff={onDiff} close={close} />;
  if (shown.kind === 'write') return <MemoryForm title={shown.entry ? 'Edit memory' : 'New memory'} start={shown.start} focused={focused} save={(fields) => saveMemory(deps, agent.id, fields, shown.entry)} close={close} />;
  const entry = memory.entries.find((one) => one.id === shown.id);
  return entry ? <Read acts={acts} entry={entry} text={memoryText(entry, memory.entries, names)} focused={focused} /> : <Detail title="Memory" text="*That memory is no longer there.*" focused={focused} close={close} />;
}

function useNames(): MemoryNames {
  const store = useLiveSessions();
  return { projects: new Map(store.projects.map((project) => [project.id, project.name])), session: sessionNamer(store) };
}

const rowOf = (item: MemoryItem, entries: readonly AgentMemory[], names: MemoryNames): ListRow => ('entry' in item ? memoryRow(item.entry, entries, names) : { title: item.heading, tone: 'accent' });

/** The filter of the list, and the key that picks it. */
function useFilter(entries: readonly AgentMemory[], names: MemoryNames) {
  const { dialogs } = useShell();
  const [picked, setPicked] = useState(ALL);
  const choices = filterChoices(entries, names.projects);
  // A place with no entry left is shown no more.
  const now = choices.find((choice) => choice.id === picked) ?? { id: ALL, title: 'All' };
  const pick = async (): Promise<void> => {
    const id = await dialogs.pick({ title: 'Show', choices, initial: now.id });
    if (id !== null) setPicked(id);
  };
  return { filter: now.id, name: now.title, key: { key: 'f', label: 'show', run: () => void pick() } };
}

function Entries(props: EntriesProps): ReactNode {
  const { memory, deps, focused } = props;
  const names = useNames();
  const visit = useOpenSession();
  const [selected, setSelected] = useState<string | null>(null);
  const [open, setOpen] = useState<Open>(null);
  const filter = useFilter(memory.entries, names);
  const items = memoryItems(memoryShown(memory.entries, filter.filter));
  const entries = items.flatMap((item) => ('entry' in item ? [item.entry] : []));
  const current = entries.find((one) => one.id === selected) ?? entries[0];
  const acts: Acts = { deps, open: setOpen, visit };
  const add: KeyBinding = { key: 'n', label: 'new', run: () => setOpen({ kind: 'write', start: newFields(filter.filter) }) };
  const profileId = props.agent.id;
  const learn = useLearnKeys([
    { key: 'l', label: 'from a session…', focusOn: { mode: 'session', profileId } },
    { key: 't', label: 'tidy up', focusOn: { mode: 'tidy', profileId } },
  ]);
  useKeys(focused && !open, [add, filter.key, ...learn, ...(current ? entryKeys(acts, current) : [])]);
  if (open) return <Opened {...props} shown={open} names={names} acts={acts} />;
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <box flexDirection="row" flexShrink={0} paddingLeft={1}>
        <Bar share={memory.used / memory.budget} width={20} text={`${usedPercent(memory.used, memory.budget)}% of ${memory.budget.toLocaleString('en-US')} characters · Show: ${filter.name}`} />
      </box>
      {/* Enter is one of the entry's keys above. */}
      <List
        items={items}
        keyOf={(item) => item.id}
        row={(item) => rowOf(item, memory.entries, names)}
        skips={(item) => !('entry' in item)}
        focused={focused}
        selected={selected}
        onSelect={(item) => setSelected(item.id)}
        filterable
        empty="Nothing to remember here yet. n writes an entry; its sessions can propose more."
      />
    </box>
  );
}

export function MemoryTab({ agent, focused, reload, onDiff }: TabProps): ReactNode {
  const { link, dialogs } = useShell();
  const loaded = useMemory(agent.id);
  // What the entries cite may have gone since: the computer says so by an event.
  useEffect(() => {
    request(link, 'check-agent-memory', agent.id).catch(nothing);
  }, [link, agent.id]);
  const deps: MemoryDeps = {
    link,
    dialogs,
    reload: () => {
      loaded.reload();
      reload();
    },
  };
  return <State of={loaded}>{(memory) => <Entries memory={memory} deps={deps} agent={agent} focused={focused} onDiff={onDiff} />}</State>;
}
