// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The one editor of a squad, new or changed: what it is called and for, who is in it and how they work. Its members are
// the agents of the catalog, those of the user and the other squads, as they are at that moment.
import { SQUAD_HOW_MAX, SQUAD_NAME_MAX, SQUAD_PART_MAX, SQUAD_PURPOSE_MAX, type SquadRow } from '@axiboard/shared/agent-squads';
import { draftOfSquad, fieldsOfDraft, memberGroups, SQUADS_WORDS, type SquadDraft } from '@axiboard/shared/agents-squads-text';
import type { AgentCatalogList } from '@axiboard/shared/agent-catalog';
import type { AgentProfileRow } from '@axiboard/shared/agent-profile';
import { useState, type ReactNode } from 'react';
import type { Dialogs, KeyBinding, ViewProps } from '../../ui/contract';
import { useKeys, useLoaded, useShell, useUnsaved } from '../../ui/hooks';
import { List, Message, plainText, State } from '../../ui/kit';
import { editableText } from '../../ui/plain-text';
import { accepted, attempt } from '../../ui/attempt';
import type { Link } from '../../link/link';
import { ask } from './data';
import { editorRows, moved, withPart, without, type EditorRow } from './squad-rows';

interface Known {
  readonly rows: readonly AgentProfileRow[];
  readonly catalog: AgentCatalogList;
  readonly squads: readonly SquadRow[];
}

interface Read {
  readonly known: Known;
  readonly squad: SquadRow | null;
}

async function read(link: Link, id: string | undefined): Promise<Read> {
  const rows = await ask(link, 'get-agent-profiles');
  const catalog = accepted(await link.request('get-agent-catalog'));
  const { squads } = accepted(await link.request('get-agent-squads'));
  const squad = squads.find((one) => one.id === id) ?? null;
  if (id !== undefined && !squad) throw new Error('That squad is no longer there.');
  return { known: { rows, catalog, squads }, squad };
}

type Change = (next: SquadDraft) => void;

interface Editing {
  readonly dialogs: Dialogs;
  readonly draft: SquadDraft;
  readonly change: Change;
}

/** The dialog that picks who joins, among those who are not in it. */
async function addMember({ dialogs, draft, change }: Editing, { known, squad }: Read): Promise<void> {
  const free = memberGroups(known, squad, draft).flatMap(({ name, members }) => members.map((member) => ({ group: name, member })));
  const picked = await dialogs.pick({ title: SQUADS_WORDS.addMember, choices: free.map(({ group, member }, at) => ({ id: String(at), title: plainText(member.name), detail: plainText(`${group} · ${member.role}`) })) });
  if (picked === null) return;
  for (const { member } of free.slice(Number(picked), Number(picked) + 1)) change({ ...draft, members: [...draft.members, member] });
}

/** What the desktop's fields take, each by its limit. */
const MOST = { name: SQUAD_NAME_MAX, purpose: SQUAD_PURPOSE_MAX, how: SQUAD_HOW_MAX };

async function write({ dialogs, draft, change }: Editing, field: 'name' | 'purpose' | 'how'): Promise<void> {
  const titles = { name: SQUADS_WORDS.name, purpose: SQUADS_WORDS.purpose, how: SQUADS_WORDS.how };
  const labels = { name: 'A short name for the squad', purpose: SQUADS_WORDS.purposeHint, how: SQUADS_WORDS.howHint };
  const typed = await dialogs.prompt({ title: titles[field], label: labels[field], verb: 'set', initial: editableText(draft[field]), multiline: field === 'how' });
  if (typed !== null) change({ ...draft, [field]: typed.slice(0, MOST[field]) });
}

async function writePart({ dialogs, draft, change }: Editing, { at, member }: Extract<EditorRow, { kind: 'member' }>): Promise<void> {
  const typed = await dialogs.prompt({ title: `${SQUADS_WORDS.part}: ${plainText(member.name)}`, label: 'What this member does in the squad', verb: 'set', initial: editableText(member.part) });
  if (typed !== null) change(withPart(draft, at, typed.slice(0, SQUAD_PART_MAX)));
}

function open(editing: Editing, data: Read, row: EditorRow): void {
  if (row.kind === 'field') void write(editing, row.key);
  else if (row.kind === 'member') void writePart(editing, row);
  else if (row.kind === 'add') void addMember(editing, data);
}

function memberKeys({ draft, change }: Editing, row: EditorRow | undefined): KeyBinding[] {
  if (row?.kind !== 'member') return [];
  return [
    { key: 'delete', label: 'remove', run: () => change(without(draft, row.at)) },
    { key: 'shift+up', label: 'move', run: () => change(moved(draft, row.at, -1)) },
    { key: 'shift+down', label: 'move', run: () => change(moved(draft, row.at, 1)) },
  ];
}

/** The squad as it is being written, and the saving of it. */
function useDraftOf({ squad }: Read) {
  const { link, dialogs, navigation } = useShell();
  const [written, setWritten] = useState<SquadDraft | null>(null);
  const draft = written ?? draftOfSquad(squad);
  const saved = useUnsaved(written ? 'the squad you are writing' : null);
  const save = async (): Promise<void> => {
    const done = await attempt(dialogs, async () => accepted(await link.request('save-agent-squad', squad?.id ?? null, fieldsOfDraft(draft))));
    if (!done) return;
    saved();
    navigation.close();
  };
  return { editing: { dialogs, draft, change: setWritten }, save };
}

function Editor({ data, focused }: Readonly<{ data: Read; focused: boolean }>): ReactNode {
  const { navigation } = useShell();
  const { editing, save } = useDraftOf(data);
  const [selected, setSelected] = useState<string | null>('name');
  const rows = editorRows(editing.draft);
  const current = rows.find((row) => row.key === selected);
  useKeys(focused, [...memberKeys(editing, current), { key: 'ctrl+s', label: 'save', run: () => void save() }, { key: 'escape', label: 'cancel', run: () => navigation.close() }]);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={data.squad ? plainText(data.squad.name) : SQUADS_WORDS.create} tone="accent" />
      <List items={rows} keyOf={(row) => row.key} row={(row) => row.row} focused={focused} skips={(row) => row.kind === 'note'} onSelect={(row) => setSelected(row.key)} onOpen={(row) => open(editing, data, row)} />
      {current?.help ? (
        <box maxHeight={6} flexShrink={0} overflow="hidden">
          <Message text={current.help} />
        </box>
      ) : null}
    </box>
  );
}

export function SquadEditorView({ target, focused }: ViewProps): ReactNode {
  const id = target.focusOn?.['id'];
  const loaded = useLoaded(`squad:${String(id)}`, (link) => read(link, id));
  return <State of={loaded}>{(data) => <Editor key={String(id)} data={data} focused={focused} />}</State>;
}
