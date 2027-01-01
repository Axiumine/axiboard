// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Plans": the plan files the CLIs wrote, grouped, filtered and sorted as on the desktop. Enter reads one, "e" edits it,
// "a" adds its steps to a project's plan, "f" searches in the texts; in one that is read, "y" copies its text or path.
import type { Plan } from '@axiboard/shared/plans-list-model';
import type { ReactNode } from 'react';
import { useCopy } from '../../ui/clipboard';
import type { KeyBinding, ViewProps } from '../../ui/contract';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { List, MarkdownText, Message, State } from '../../ui/kit';
import { plainText } from '../../ui/plain-text';
import { usePreference } from '../../ui/preferences';
import { SearchField } from '../../ui/search-field';
import { useNow } from '../attempt';
import { createKept } from '../files/kept';
import { useWatched } from '../files/use-watch';
import { endUnlessHeld, useSearchText } from '../sessions/use-search';
import { askPlanChoices, clearedFilters, filterSummary } from './plans-menu';
import { choicesOf, emptyPlansText, PLAN_LIST, planKey, planListRow, planRows, storedChoices, type PlanChoices, type PlanFileRow } from './plans-model';
import { useAdopt, useEdit, useFound, usePlanText } from './use-plans';

/** What going into the editor and back must not lose: the row, the plan being read and the closed groups. */
interface Place {
  readonly selected: string | null;
  readonly reading: string | null;
  readonly closed: ReadonlySet<string>;
}

const usePlace = createKept<Place>();

interface PlanFile {
  readonly content: string;
  readonly filePath: string;
}

/** The plan as it is on disk: it is read again when a session writes it, and its text or path can be copied. */
function PlanText({ file, focused, reload }: Readonly<{ file: PlanFile; focused: boolean; reload: () => void }>): ReactNode {
  const copy = useCopy();
  useWatched(file.filePath, reload);
  useKeys(focused, [
    { key: 'y', label: 'copy text', run: () => copy(file.content) },
    { key: 'shift+y', label: 'copy path', run: () => copy(file.filePath) },
  ]);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={plainText(file.filePath)} />
      <MarkdownText content={plainText(file.content)} focused={focused} />
    </box>
  );
}

function Reader({ plan, focused }: Readonly<{ plan: Plan; focused: boolean }>): ReactNode {
  const loaded = usePlanText(plan);
  return <State of={loaded}>{(file) => <PlanText file={file} focused={focused} reload={loaded.reload} />}</State>;
}

interface Acts {
  readonly adopt: ((plan: Plan) => void) | null;
  readonly edit: (plan: Plan) => void;
}

function planKeys(plan: Plan | undefined, { adopt, edit }: Acts): KeyBinding[] {
  if (!plan) return [];
  const keys: KeyBinding[] = [{ key: 'e', label: 'edit', run: () => edit(plan) }];
  if (adopt) keys.push({ key: 'a', label: 'adopt', run: () => adopt(plan) });
  return keys;
}

function useActs(): Acts {
  const { link } = useShell();
  const adopt = useAdopt();
  const edit = useEdit();
  return { adopt: link.has('adopt-plan') ? (plan) => void adopt(plan) : null, edit: (plan) => void edit(plan) };
}

function usePlanChoices(plans: readonly Plan[]) {
  const { dialogs } = useShell();
  const [stored, store] = usePreference(PLAN_LIST);
  const choices = choicesOf(stored, plans);
  const set = (next: PlanChoices): void => store(storedChoices(next));
  const ask = async (): Promise<void> => {
    const next = await askPlanChoices(dialogs, plans, choices);
    if (next) set(next);
  };
  return { choices, set, ask: () => void ask() };
}

function usePlanList(plans: readonly Plan[]) {
  const { choices, set, ask } = usePlanChoices(plans);
  const search = useSearchText();
  const found = useFound(search.query, choices.titles);
  const now = useNow();
  const [place, setPlace] = usePlace('plans', () => ({ selected: null, reading: null, closed: new Set<string>() }));
  const rows = planRows(plans, { choices, closed: place.closed, found, now });
  const open = (row: PlanFileRow): void =>
    setPlace((was) => {
      if (row.kind === 'plan') return { ...was, reading: row.key };
      return { ...was, closed: new Set(was.closed.has(row.key) ? [...was.closed].filter((key) => key !== row.key) : [...was.closed, row.key]) };
    });
  const select = (row: PlanFileRow): void => setPlace((was) => ({ ...was, selected: row.key }));
  const close = (): void => setPlace((was) => ({ ...was, reading: null }));
  return { choices, set, ask, search, found, now, rows, open, select, close, selected: place.selected, reading: plans.find((plan) => planKey(plan) === place.reading) };
}

type PlanList = ReturnType<typeof usePlanList>;

function listKeys(list: PlanList, filtered: boolean): KeyBinding[] {
  const keys: KeyBinding[] = [
    { key: 'v', label: 'view', run: list.ask },
    { key: 'f', label: 'search', run: list.search.open },
  ];
  if (filtered) keys.push({ key: 'shift+v', label: 'clear filters', run: () => list.set(clearedFilters(list.choices)) });
  if (list.search.query) keys.push({ key: 'escape', label: 'end search', run: endUnlessHeld(list.search.end) });
  return keys;
}

function Found({ list, focused }: Readonly<{ list: PlanList; focused: boolean }>): ReactNode {
  const { search, choices, set } = list;
  if (!search.typing) return search.query ? <Message text={`Search: "${search.query}" in ${choices.titles ? 'titles' : 'texts'}`} /> : null;
  return <SearchField query={search.text} where={choices.titles ? 'titles' : 'texts'} placeholder="Search plans..." focused={focused} onType={search.type} onKeep={search.keep} onEnd={search.end} onWhere={() => set({ ...choices, titles: !choices.titles })} />;
}

function Plans({ plans, focused }: Readonly<{ plans: readonly Plan[]; focused: boolean }>): ReactNode {
  const list = usePlanList(plans);
  const acts = useActs();
  const { reading, rows, search, choices } = list;
  const row = rows.find((one) => one.key === list.selected) ?? rows[0];
  const current = row?.kind === 'plan' ? row.plan : undefined;
  const summary = filterSummary(plans, choices);
  const listFocused = focused && !search.typing;
  const back: KeyBinding = { key: 'escape', label: 'back', run: list.close };
  useKeys(listFocused, reading ? [...planKeys(reading, acts), back] : [...planKeys(current, acts), ...listKeys(list, summary !== '')]);
  if (reading) return <Reader plan={reading} focused={focused} />;
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Found list={list} focused={focused} />
      {summary ? <Message text={summary} tone="accent" /> : null}
      <List items={rows} keyOf={(one) => one.key} row={(one) => planListRow(one, choices, list.now)} focused={listFocused} selected={list.selected} onSelect={list.select} onOpen={list.open} filterable empty={emptyPlansText(plans, list)} />
    </box>
  );
}

export function PlansView({ focused }: ViewProps): ReactNode {
  const loaded = useLoaded('plan-files', (link) => link.request('get-plans'));
  return <State of={loaded}>{(plans) => <Plans plans={plans} focused={focused} />}</State>;
}
