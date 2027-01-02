// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The squads of agents: each with what it is for, its members under it, and what can be done with it.
import type { SquadRow, SquadsState } from '@axiboard/shared/agent-squads';
import { nothingText } from '@axiboard/shared/agents-catalog-list';
import { matchingSquads, memberId, squadLine, squadMark, squadProblems, SQUADS_WORDS } from '@axiboard/shared/agents-squads-text';
import { useState, type ReactNode } from 'react';
import type { KeyBinding } from '../../ui/contract';
import { useKeys, useShell, type Loaded } from '../../ui/hooks';
import { List, Message, plainText, useCopy, type ListRow } from '../../ui/kit';
import { useLiveSessions } from '../../ui/live-sessions';
import { shareInRepository } from './repository';
import { NO_CATALOG } from './roster-data';
import { copySquad, deleteSquad, duplicateSquad, editSquad, restoreSquad, restoreSquads, startSquad, type SquadDeps } from './squad-actions';

type Item = { readonly key: string; readonly squad: SquadRow; readonly row: ListRow };

function head(squad: SquadRow, open: boolean): Item {
  const title = plainText(squad.name);
  return { key: squad.id, squad, row: { title, detail: plainText(squad.purpose), mark: open ? '▾' : '▸', tone: 'accent' } };
}

/** What is under an open squad: how big it is, what is wrong, and its members. */
function under(squad: SquadRow): Item[] {
  const line = (key: string, row: ListRow): Item => ({ key: `${squad.id}:${key}`, squad, row });
  return [
    line('about', { title: `@${squad.id} · ${squadMark(squad.origin)} · ${squadLine(squad)}`, indent: 2, tone: 'muted' }),
    ...squadProblems(squad).map((text, at) => line(`problem:${at}`, { title: plainText(text), indent: 2, mark: '!', tone: 'warning' })),
    ...squad.members.map((member, at) => line(`member:${memberId(member)}`, { title: plainText(`${at + 1}. ${member.name}`), detail: plainText(member.part || member.role), indent: 4 })),
  ];
}

function squadKeys(deps: SquadDeps, squad: SquadRow, more: { copy: (text: string) => boolean; start: () => void }): KeyBinding[] {
  const starts = squad.problem ? [] : [{ key: 's', label: 'new squad', run: more.start }];
  const restores = squad.origin === 'changed' ? [{ key: 'r', label: 'restore', run: () => void restoreSquad(deps, squad) }] : [];
  // One of Axiboard's, unchanged, is on every computer already.
  const share = (): void => shareInRepository(deps.navigation, { what: 'squad', id: squad.id, name: squad.name });
  const shares = squad.origin === 'default' ? [] : [{ key: 'w', label: 'share in a repository', run: share }];
  return [
    ...starts,
    ...shares,
    { key: 'e', label: 'edit', run: () => editSquad(deps, squad.id) },
    { key: 'd', label: 'duplicate', run: () => void duplicateSquad(deps, squad) },
    { key: 'c', label: 'copy JSON', run: () => void copySquad(deps, squad, more.copy) },
    ...restores,
    { key: 'delete', label: 'delete', run: () => void deleteSquad(deps, squad) },
  ];
}

function useSquadKeys(deps: SquadDeps, state: SquadsState, current: SquadRow | undefined, focused: boolean): void {
  const { projects } = useLiveSessions();
  const copy = useCopy();
  const defaults = state.changedDefaults ? [{ key: 'shift+r', label: 'restore defaults', run: () => void restoreSquads(deps) }] : [];
  const own = current ? squadKeys(deps, current, { copy, start: () => void startSquad(deps, current, projects) }) : [];
  useKeys(focused, [{ key: 'n', label: 'create squad', run: () => editSquad(deps) }, ...own, ...defaults]);
}

function Squads({ state, query, focused, reload }: Readonly<{ state: SquadsState; query: string; focused: boolean; reload: () => void }>): ReactNode {
  const { link, dialogs, navigation } = useShell();
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [selected, setSelected] = useState<string | null>(null);
  const items = matchingSquads(state.squads, query).flatMap((squad) => (open.has(squad.id) ? [head(squad, true), ...under(squad)] : [head(squad, false)]));
  const current = (items.find((item) => item.key === selected) ?? items[0])?.squad;
  useSquadKeys({ link, dialogs, navigation, reload }, state, current, focused);
  const toggle = ({ squad }: Item): void => {
    const next = new Set(open);
    if (!next.delete(squad.id)) next.add(squad.id);
    setOpen(next);
    setSelected(squad.id);
  };
  const empty = nothingText('squads', query.trim() !== '', NO_CATALOG);
  return <List items={items} keyOf={(item) => item.key} row={(item) => item.row} focused={focused} selected={selected} onSelect={(item) => setSelected(item.key)} onOpen={toggle} empty={empty} />;
}

export function SquadsList({ squads: loaded, query, focused }: Readonly<{ squads: Loaded<SquadsState>; query: string; focused: boolean }>): ReactNode {
  useKeys(focused && !loaded.data, [{ key: 'r', label: 'retry', run: loaded.reload }]);
  if (!loaded.data) return <Message text={loaded.error ? `${SQUADS_WORDS.unread} ${loaded.error}` : SQUADS_WORDS.loading} />;
  // One that cannot be read again keeps what was read, and says why.
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      {loaded.error ? <Message text={`${SQUADS_WORDS.unread} ${loaded.error}`} tone="danger" /> : null}
      <Squads state={loaded.data} query={query} focused={focused} reload={loaded.reload} />
    </box>
  );
}
