// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The agents in Agents & Squads: every one of the catalog and of the user's, with whether sessions can call it, its
// name, what it is for and its instructions. One of the catalog becomes the user's when something of it is saved, never
// before.
import { catalogIdOf, type AgentCatalogList } from '@axiboard/shared/agent-catalog';
import type { AgentDraft, AgentProfileRow } from '@axiboard/shared/agent-profile';
import { REPOSITORY_WORDS } from '@axiboard/shared/agents-repository';
import { AGENTS_SHOWN, listedAgents, restoreAgentQuestion, SQUADS_WORDS, type ListedAgent } from '@axiboard/shared/agents-squads-text';
import { useState, type ReactNode } from 'react';
import type { Choice, Dialogs, Navigation } from '../../ui/contract';
import { useKeys, useShell } from '../../ui/hooks';
import { List, Message, plainText, State, type ListRow } from '../../ui/kit';
import { editableText } from '../../ui/plain-text';
import { accepted, attempt } from '../../ui/attempt';
import type { Link } from '../../link/link';
import { ask, useAgents } from './data';
import { Editor } from './editor';
import { FindLine, findKeys, useFind } from './find-line';
import { shareInRepository } from './repository';
import { NO_CATALOG, useCatalog, useChangedAgents } from './roster-data';

interface Deps {
  readonly link: Link;
  readonly dialogs: Dialogs;
  readonly navigation: Navigation;
  readonly reload: () => void;
  readonly edit: (editing: Editing) => void;
  /** The cursor goes to this key. */
  readonly select: (key: string) => void;
}

interface Editing {
  readonly one: ListedAgent;
  readonly text: string;
}

/** The profile of the row: one of the catalog that is nobody's yet is made the user's first, and the cursor follows. */
async function profileOf({ link, select }: Deps, { key }: ListedAgent): Promise<string> {
  const ready = catalogIdOf(key);
  if (ready === null) return key;
  const { id } = accepted(await link.request('adopt-catalog-agent', ready));
  select(id);
  return id;
}

async function save(deps: Deps, one: ListedAgent, change: () => AgentDraft | Promise<AgentDraft>): Promise<boolean> {
  const done = await attempt(deps.dialogs, async () => {
    const draft = await change();
    await ask(deps.link, 'update-agent-profile', await profileOf(deps, one), draft);
  });
  deps.reload();
  return done;
}

async function instructionsOf(link: Link, { key }: ListedAgent): Promise<string> {
  const ready = catalogIdOf(key);
  if (ready !== null) return accepted(await link.request('get-catalog-agent', ready)).instructions;
  const profile = await ask(link, 'get-agent-profile', key);
  if (!profile) throw new Error('That agent is no longer there.');
  return profile.instructions;
}

async function rename(deps: Deps, one: ListedAgent): Promise<void> {
  const name = (await deps.dialogs.prompt({ title: SQUADS_WORDS.name, label: 'The name of the agent', verb: 'rename', initial: editableText(one.name) }))?.trim();
  if (!name) return;
  const role = await deps.dialogs.prompt({ title: SQUADS_WORDS.purpose, label: 'What the agent does, in a line', verb: 'save', initial: editableText(one.role) });
  if (role !== null) await save(deps, one, () => ({ name, role }));
}

async function usual(deps: Deps, one: ListedAgent, catalogId: string): Promise<void> {
  const yes = await deps.dialogs.confirm({ title: `Instructions of the catalog for ${plainText(one.name)}?`, text: 'They take the place of its own. The ones of now stay in its history, on its page.', yes: 'Put back', danger: true });
  if (yes) await save(deps, one, async () => ({ instructions: accepted(await deps.link.request('get-catalog-agent', catalogId)).instructions }));
}

async function restore(deps: Deps, { key, name }: ListedAgent): Promise<void> {
  if (!(await deps.dialogs.confirm({ ...restoreAgentQuestion(plainText(name)), danger: true }))) return;
  await attempt(deps.dialogs, async () => accepted(await deps.link.request('restore-default-agent', key)));
  deps.reload();
}

function choicesOf({ key, agent, row, isChanged }: ListedAgent): Choice[] {
  const own = catalogIdOf(key) === null;
  return [
    { id: 'words', title: 'Name and description…' },
    { id: 'instructions', title: 'Instructions…' },
    ...(own && agent ? [{ id: 'usual', title: 'Instructions as the catalog has them…' }] : []),
    { id: 'page', title: 'Open its page', detail: 'Memory, skills and permissions' },
    // One of the catalog that is nobody's yet is on every computer already.
    ...(row ? [{ id: 'share', title: REPOSITORY_WORDS.share }] : []),
    ...(isChanged ? [{ id: 'restore', title: 'Restore…' }] : []),
  ];
}

function openPage({ navigation }: Deps, { key }: ListedAgent): void {
  const ready = catalogIdOf(key);
  navigation.open(ready === null ? 'agents.page' : 'agents.catalog', { focusOn: { id: ready ?? key } });
}

async function menu(deps: Deps, one: ListedAgent): Promise<void> {
  const picked = await deps.dialogs.pick({ title: plainText(one.name), choices: choicesOf(one) });
  const { agent, row } = one;
  if (picked === 'share' && row) shareInRepository(deps.navigation, { what: 'agent', id: row.id, name: one.name });
  if (picked === 'words') await rename(deps, one);
  if (picked === 'instructions') await attempt(deps.dialogs, async () => deps.edit({ one, text: await instructionsOf(deps.link, one) }));
  if (picked === 'usual' && agent) await usual(deps, one, agent.id);
  if (picked === 'page') openPage(deps, one);
  if (picked === 'restore') await restore(deps, one);
}

function markOf({ agent, isChanged }: ListedAgent): string {
  if (!agent) return 'Yours';
  return isChanged ? 'Changed' : '';
}

const callableOf = ({ row }: ListedAgent): boolean => row?.callable ?? true;

function rowOf(one: ListedAgent): ListRow {
  const callable = callableOf(one);
  const detail = [markOf(one), one.role].filter(Boolean).join(' · ');
  return { title: plainText(one.name), detail: plainText(detail), mark: callable ? '[x]' : '[ ]', tone: callable ? 'ok' : 'muted' };
}

/** What the list is narrowed to and where its cursor is: kept while the editor takes its place. */
function useKept() {
  const find = useFind();
  const [area, setArea] = useState('');
  const [selected, select] = useState<string | null>(null);
  return { find, area, setArea, selected, select };
}

type Kept = ReturnType<typeof useKept>;

/** What the search and the area leave, and the area's choice. */
function useListed(rows: readonly AgentProfileRow[], catalog: AgentCatalogList, { find, area, setArea }: Kept) {
  const { dialogs } = useShell();
  const changed = useChangedAgents();
  const areas = [...AGENTS_SHOWN, ...catalog.areas];
  const pickArea = async (): Promise<void> => {
    const picked = await dialogs.pick({ title: 'Which agents', initial: area, choices: areas.map(({ id, name }) => ({ id, title: name })) });
    if (picked !== null) setArea(picked);
  };
  return {
    listed: listedAgents({ catalog, rows }, { query: find.query, area, changed: changed.data ?? [] }),
    areaName: String(new Map(areas.map(({ id, name }) => [id, name])).get(area)),
    pickArea: () => void pickArea(),
    reloadChanged: changed.reload,
  };
}

interface RowsProps {
  readonly rows: readonly AgentProfileRow[];
  readonly focused: boolean;
  readonly reload: () => void;
  readonly edit: (editing: Editing) => void;
  readonly kept: Kept;
}

function Rows({ rows, focused, reload, edit, kept }: RowsProps): ReactNode {
  const { link, dialogs, navigation } = useShell();
  const catalog = useCatalog().data ?? NO_CATALOG;
  const { find, selected, select } = kept;
  const { listed, areaName, pickArea, reloadChanged } = useListed(rows, catalog, kept);
  const both = (): void => {
    reload();
    reloadChanged();
  };
  const deps: Deps = { link, dialogs, navigation, edit, select, reload: both };
  // One that is not read yet takes no key: the first of the list would be changed in its place.
  const current = selected === null ? listed[0] : listed.find((one) => one.key === selected);
  const switched = current ? [{ key: 'space', label: 'callable', run: () => void save(deps, current, () => ({ callable: !callableOf(current) })) }] : [];
  const live = focused && !find.typing;
  useKeys(live, [...switched, { key: 'a', label: 'which', run: pickArea }, ...findKeys(find)]);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={`${areaName} · ${listed.length} shown. The mark says whether sessions can call an agent.`} />
      <FindLine find={find} focused={focused} />
      <List items={listed} keyOf={(one) => one.key} row={rowOf} focused={live} selected={selected} onSelect={(one) => select(one.key)} onOpen={(one) => void menu(deps, one)} empty={SQUADS_WORDS.noAgent} />
    </box>
  );
}

function Instructions({ editing, focused, close, select }: Readonly<{ editing: Editing; focused: boolean; close: () => void; select: (key: string) => void }>): ReactNode {
  const { link, dialogs, navigation } = useShell();
  const deps: Deps = { link, dialogs, navigation, select, reload: () => undefined, edit: () => undefined };
  const { one, text } = editing;
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text="New sessions are told this text. Its earlier versions are on its page, under Instructions." />
      <Editor title={`Instruction text of ${plainText(one.name)}`} initial={text} focused={focused} save={(written) => save(deps, one, () => ({ instructions: written }))} close={close} />
    </box>
  );
}

export function ListedAgents({ focused }: Readonly<{ focused: boolean }>): ReactNode {
  const agents = useAgents();
  const kept = useKept();
  const [editing, setEditing] = useState<Editing | null>(null);
  // The editor asks before it drops what is not saved, then closes.
  if (editing) return <Instructions editing={editing} focused={focused} close={() => setEditing(null)} select={kept.select} />;
  return <State of={agents}>{(rows) => <Rows rows={rows} focused={focused} reload={agents.reload} edit={setEditing} kept={kept} />}</State>;
}
