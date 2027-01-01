// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Sessions list, as the desktop's: of every project, or of one. Enter opens a session, "." or a right click its menu,
// "v" Filter & view, "f" the search; the filters that hide sessions are chips over the list that take each one off.
import type { ReactNode } from 'react';
import { useState } from 'react';
import { fieldsOf } from '../../../../src/common/unknown-values';
import type { KeyBinding, ViewProps } from '../../ui/contract';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { List, Message } from '../../ui/kit';
import { clicked } from '../../ui/mouse';
import { SearchField } from '../../ui/search-field';
import { useTheme } from '../../ui/theme';
import { useWidth } from '../../ui/use-width';
import { askWhere } from '../session-overview/search';
import { WHERE_NAMES } from '../session-overview/prefs';
import { useListActions, type ListActions } from './list-actions';
import { useAsked } from './list-asked';
import { askList, chipsOfList, resetFilters, type ListChip } from './list-filter';
import { isRunning, type SessionRowItem } from './list-model';
import { listRow } from './list-rows';
import { useListPage, type ListPage } from './use-list-page';

/** The last message of the closed session selected, as the desktop's closed cards show it. */
function usePreview(sessionId: string | null): string {
  const loaded = useLoaded(`preview:${sessionId ?? ''}`, async (link) => {
    if (!sessionId || !link.has('get-session-previews')) return '';
    const preview = fieldsOf(await link.request('get-session-previews', [sessionId]))[sessionId];
    return typeof preview === 'string' ? preview : '';
  });
  return loaded.data ?? '';
}

/** The rows the last message, and the facts, take at most: more of them would push the list out of sight. */
const PREVIEW_ROWS = 3;
const FACT_ROWS = 2;

/** The start of a text: its blank lines are left out, and what does not fit in the rows is cut. */
function Cut({ text, rows }: Readonly<{ text: string; rows: number }>): ReactNode {
  const written = text
    .split('\n')
    .filter((line) => line.trim())
    .join('\n');
  return (
    <box flexShrink={0} maxHeight={rows} overflow="hidden">
      <Message text={written} />
    </box>
  );
}

/** The session of a row, when the row is one's. */
const sessionIdOf = (row: SessionRowItem | undefined): string | null => {
  if (row?.kind === 'session') return row.card.id;
  return row?.kind === 'earlier' ? row.session.sessionId : null;
};

/** Under the list, what the row of the cursor has no room for, and the last message of a closed session. */
function Selected({ page, row, room }: Readonly<{ page: ListPage; row: SessionRowItem | undefined; room: number }>): ReactNode {
  const id = sessionIdOf(row);
  const preview = usePreview(id !== null && !isRunning(page.facts, id) ? id : null);
  const all = row && id !== null ? listRow(row, page.facts, page.data.now).detail : undefined;
  const cut = row && id !== null && listRow(row, page.facts, page.data.now, room).detail !== all;
  return (
    <>
      {cut ? <Cut text={String(all)} rows={FACT_ROWS} /> : null}
      {preview ? <Cut text={preview} rows={PREVIEW_ROWS} /> : null}
    </>
  );
}

function summary({ list, search, choices }: ListPage): string {
  const counted = `${list.total} session${list.total === 1 ? '' : 's'} · ${list.running} running`;
  if (!search.query) return counted;
  const found = `${counted} · with "${search.query}" in their ${choices.where === 'titles' ? 'titles' : 'titles or messages'}`;
  return search.leftOut.size ? `${found} · ${search.leftOut.size} left out` : found;
}

function emptyText({ data, search }: ListPage): string {
  if (data.loading) return 'Loading…';
  return search.query ? 'No session matches the search' : 'No sessions';
}

/** The filters that hide sessions: a click takes one off. */
function Chips({ chips, off }: Readonly<{ chips: readonly ListChip[]; off: (chip: ListChip) => void }>): ReactNode {
  const theme = useTheme();
  if (!chips.length) return null;
  return (
    <box height={1} flexShrink={0} flexDirection="row" overflow="hidden">
      {chips.map((chip) => (
        <text key={chip.label} flexShrink={0} fg={theme.accent} onMouseDown={clicked(() => off(chip))}>
          {`[${chip.label} ×] `}
        </text>
      ))}
    </box>
  );
}

function useAsks(page: ListPage) {
  const { dialogs } = useShell();
  const { choices, setChoices, names, inProject } = page;
  const view = async (): Promise<void> => {
    const next = await askList(dialogs, choices, { names, inProject });
    if (next) setChoices(next);
  };
  const where = async (): Promise<void> => {
    const asked = await askWhere(dialogs, choices);
    if (asked) setChoices({ ...choices, ...asked });
  };
  return { view: () => void view(), where: () => void where() };
}

interface Keyed {
  readonly page: ListPage;
  readonly actions: ListActions;
  readonly view: () => void;
  readonly start: () => void;
}

function keysOf({ page, actions, view, start }: Keyed, row: SessionRowItem | undefined): KeyBinding[] {
  const reset = chipsOfList(page.choices, page.names).length ? [{ key: 'shift+v', label: 'reset filters', run: () => page.setChoices(resetFilters(page.choices)) }] : [];
  return [{ key: 'n', label: 'new', run: start }, { key: 'v', label: 'view', run: view }, { key: 'f', label: 'search', run: page.search.open }, { key: 's', label: 're-sort', run: page.resort }, ...reset, ...actions.keys(row)];
}

export function SessionsView({ target, focused }: ViewProps): ReactNode {
  const { navigation } = useShell();
  const page = useListPage(target.projectId);
  useAsked(target.focusOn, page);
  const actions = useListActions(page);
  const asks = useAsks(page);
  const [selected, setSelected] = useState<string | null>(null);
  const { ref, width, measure } = useWidth();
  // A row gives its facts less than half of it (ui/list.tsx).
  const room = Math.max(0, Math.floor(width * 0.45) - 1);
  const { list, search, facts, data } = page;
  const row = list.rows.find((one) => one.key === selected);
  const listFocused = focused && !search.typing;
  const start = (): void => navigation.open('sessions.new', target.projectId ? { projectId: target.projectId } : {});
  useKeys(listFocused, keysOf({ page, actions, view: asks.view, start }, row));
  return (
    <box ref={ref} onSizeChange={measure} flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      {search.typing ? <SearchField query={search.text} where={WHERE_NAMES[page.choices.where]} focused={focused} onType={search.type} onKeep={search.keep} onEnd={search.end} onWhere={asks.where} /> : null}
      <Message text={summary(page)} />
      <Chips chips={chipsOfList(page.choices, page.names)} off={(chip) => page.setChoices(chip.off)} />
      {data.error ? <Message text={`Error: ${data.error}`} tone="danger" /> : null}
      <List items={list.rows} keyOf={(one) => one.key} row={(one) => listRow(one, facts, data.now, room)} focused={listFocused} unmovedAtTop={!page.settled} onMove={page.moved} onSelect={(one) => setSelected(one.key)} onOpen={actions.open} onMenu={actions.menu} filterable empty={emptyText(page)} />
      <Selected page={page} row={row} room={room} />
    </box>
  );
}
