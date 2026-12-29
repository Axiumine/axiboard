// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The commands of one session's CLI: by tab or searched, what one does, and its Insert, Run and Copy.
import { cliLabel, type CommandCatalog, type CommandDoc } from '@axiboard/shared/command-catalog-model';
import { catalogFootnote, type CatalogUsage } from '@axiboard/shared/command-catalog-use';
import { useState, type ReactNode } from 'react';
import type { KeyBinding } from '../../ui/contract';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { List, Message, Split, Tabs, TextField, useCopy } from '../../ui/kit';
import { Detail } from '../installers/detail';
import type { SessionRow } from '../installers/session';
import { takeAction, type CommandJob } from './catalog-actions';
import { readUsage } from './catalog';
import { catalogShown, commandActions, commandDetail, commandRow, emptyCatalog, type CatalogLook, type CatalogNow, type CommandAction } from './catalog-model';

export interface CatalogPageProps {
  readonly catalog: CommandCatalog;
  readonly session: SessionRow;
  readonly focused: boolean;
  /** The keys that are about which session and CLI, from the view around. */
  readonly keys: readonly KeyBinding[];
}

/** The use of the user's own skills, for the Not used filter and the rows. */
function useUsage({ sessionId }: SessionRow, cli: string): CatalogUsage | null {
  const usage = useLoaded(`usage:${sessionId}:${cli}`, (link) => readUsage(link, sessionId, cli));
  return usage.data ?? null;
}

interface Look {
  readonly look: CatalogLook;
  readonly change: (next: Partial<CatalogLook>) => void;
  readonly searching: boolean;
  readonly search: (on: boolean) => void;
}

function useLook(): Look {
  const [look, setLook] = useState<CatalogLook>({ query: '', chosenTab: null, unused: false });
  const [searching, search] = useState(false);
  return { look, change: (next) => setLook((was) => ({ ...was, ...next })), searching, search };
}

/** The keys while the search is written: Enter keeps what was written, Escape drops it. */
const searchKeys = ({ change, search }: Look): KeyBinding[] => [
  { key: 'return', label: 'keep', run: () => search(false) },
  {
    key: 'escape',
    label: 'clear',
    run: () => {
      change({ query: '' });
      search(false);
    },
  },
];

interface Picked {
  readonly entry: CommandDoc;
  readonly actions: readonly CommandAction[];
  readonly job: CommandJob;
}

function useEntryKeys(picked: Picked | null): KeyBinding[] {
  const tools = useShell();
  if (!picked) return [];
  const { entry, actions, job } = picked;
  const [first] = actions;
  const run = actions.find(({ id }) => id === 'run');
  const keys: KeyBinding[] = [];
  if (run) keys.push({ key: 'r', label: 'run', run: () => takeAction(tools, run, job) });
  if (first) keys.push({ key: 'y', label: 'copy', run: () => job.copy(first.text.trimEnd()) });
  const { docUrl } = entry;
  if (docUrl) keys.push({ key: 'd', label: 'copy docs link', run: () => job.copy(docUrl) });
  return keys;
}

function usePageKeys(props: CatalogPageProps, state: Look, { counted, picked }: { counted: boolean; picked: Picked | null }): void {
  const { look, change, search, searching } = state;
  const entryKeys = useEntryKeys(picked);
  const rest: KeyBinding[] = [...entryKeys, ...props.keys, { key: '/', label: 'search', run: () => search(true) }];
  if (look.query) rest.push({ key: 'escape', label: 'clear', run: () => change({ query: '' }) });
  if (counted) rest.push({ key: 'u', label: look.unused ? 'all' : 'not used', run: () => change({ unused: !look.unused }) });
  useKeys(props.focused, searching ? searchKeys(state) : rest);
}

function SearchLine({ state, focused }: { readonly state: Look; readonly focused: boolean }): ReactNode {
  const { look, change, searching } = state;
  if (!searching && !look.query) return null;
  return (
    <box height={1} flexShrink={0} flexDirection="row" paddingLeft={1}>
      <TextField value={look.query} onChange={(query) => change({ query })} focused={focused && searching} placeholder="Search commands" />
    </box>
  );
}

function EntryPane({ entry, context, focused }: { readonly entry: CommandDoc | undefined; readonly context: CatalogNow; readonly focused: boolean }): ReactNode {
  if (!entry) return <Message text="No command selected" />;
  return <Detail title={entry.command} lines={commandDetail(entry, context)} focused={focused} />;
}

export function CatalogPage(props: CatalogPageProps): ReactNode {
  const { catalog, session, focused } = props;
  const tools = useShell();
  const copy = useCopy();
  const state = useLook();
  const { look, change, searching } = state;
  const usage = useUsage(session, catalog.cli);
  const [now] = useState(() => Date.now());
  const context: CatalogNow = { catalog, state: session.state, usage, now };
  const { tabs, tab, counted, entries } = catalogShown(catalog, look, usage);
  const [selected, setSelected] = useState<string | null>(null);
  const [side, setSide] = useState<'left' | 'right'>('left');
  const entry = entries.find(({ id }) => id === selected);
  const pickedOf = (one: CommandDoc): Picked => ({ entry: one, actions: commandActions(one, context), job: { entry: one, session, copy } });
  usePageKeys(props, state, { counted, picked: entry ? pickedOf(entry) : null });
  useKeys(focused && !searching, [{ key: 'tab', label: 'side', run: () => setSide(side === 'left' ? 'right' : 'left') }]);
  const listFocused = focused && !searching && side === 'left';
  const open = (one: CommandDoc): void => {
    const { actions, job } = pickedOf(one);
    takeAction(tools, actions[0], job);
  };
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={`${cliLabel(catalog.cli)} commands · Session: ${session.title}`} tone="text" />
      <SearchLine state={state} focused={focused} />
      {look.query.trim() ? null : <Tabs tabs={tabs.map(({ id, label }) => ({ id, title: label }))} active={String(tab)} onChange={(chosenTab) => change({ chosenTab })} focused={listFocused} />}
      <Split
        side={side}
        onSide={setSide}
        left={<List items={entries} keyOf={({ id }) => id} row={(one) => commandRow(one, context)} focused={listFocused} onSelect={({ id }) => setSelected(id)} onOpen={open} empty={emptyCatalog(catalog)} />}
        right={<EntryPane entry={entry} context={context} focused={focused && side === 'right'} />}
      />
      <Message text={catalogFootnote(catalog)} />
    </box>
  );
}
