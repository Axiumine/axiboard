// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The menus that set one qualifier of the search. The menu's shell is prOpenCheckMenu's;
// its body is a React root in the element it makes (the Pull Requests view's menu shell).
import * as React from 'react';
import * as AM from '../../../../../shared/src/actions-model';
import { pageDeps } from '../page-deps';
import { mountIsland } from '../../../app/mount';
import { actApi, actRemoteOpts } from './controller';
import type { ActionsTabController, Answer } from './controller';
import { PICONS } from './icons';
import type { RepoData } from './types';

interface FilterOption {
  value: string;
  label: string;
}
interface FilterSnapshot {
  list: FilterOption[];
  filter: string;
}

/** What a filter menu shows: the options offered and the text typed in its box. */
class FilterMenuStore {
  private snap: FilterSnapshot;
  private listeners = new Set<() => void>();
  constructor(list: FilterOption[]) {
    this.snap = { list, filter: '' };
  }
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  getSnapshot = (): FilterSnapshot => this.snap;
  /** actOpenFilterMenu's paint(menu, list, filter). */
  paint(list: FilterOption[], filter = ''): void {
    this.snap = { list, filter };
    for (const listener of [...this.listeners]) listener();
  }
}

/** The menu's content: its title, the search box, "Clear this filter" and the options (the shell is prOpenCheckMenu's). */
interface FilterMenuProps {
  store: FilterMenuStore;
  title: string | undefined;
  filterKey: string;
  currentValue: string;
  onChoose: (value: string) => void;
  onType: (text: string) => void;
}

function FilterMenu({ store, title, filterKey, currentValue, onChoose, onType }: Readonly<FilterMenuProps>): React.ReactElement {
  const { list, filter } = React.useSyncExternalStore(store.subscribe, store.getSnapshot);
  const shown = list.filter((o) => !filter || o.label.toLowerCase().includes(filter.toLowerCase())).slice(0, 200);
  const typed = filter && (filterKey === 'branch' || filterKey === 'actor') && !shown.some((o) => o.value === filter) ? [{ value: filter, label: filter }] : [];
  const options = [...typed, ...shown];
  return (
    <>
      <div className="act-menu-head">{title}</div>
      <input
        type="search"
        className="act-menu-filter"
        placeholder="Filter"
        aria-label={title}
        onInput={(e) => onType(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && e.currentTarget.value && (filterKey === 'branch' || filterKey === 'actor')) {
            e.preventDefault();
            onChoose(e.currentTarget.value);
          }
        }}
      />
      {currentValue ? (
        <button type="button" className="pr-filter-reset" data-act="clear" onClick={() => onChoose('')}>
          Clear this filter
        </button>
      ) : null}
      <div className="act-menu-options">
        {options.length ? (
          options.map((o) => (
            <button key={o.value} type="button" className={`pr-filter-option act-menu-option${o.value === currentValue ? ' is-on' : ''}`} data-value={o.value} onClick={() => onChoose(o.value)}>
              {o.value === currentValue ? PICONS.check(11) : <span className="act-menu-tick"></span>}
              <span>{o.label}</span>
            </button>
          ))
        ) : (
          <div className="pr-filter-empty">Nothing matches</div>
        )}
      </div>
    </>
  );
}

/** Who started or restarted one of the runs read so far, in order. */
function actorsOf(data: RepoData): string[] {
  const seen = new Set<string>();
  for (const entry of data.runs.values()) {
    for (const run of entry.data?.runs || []) {
      for (const who of [run.actor, run.triggeringActor]) if (who) seen.add(who);
    }
  }
  return [...seen].sort((a, b) => a.localeCompare(b));
}

const sameAsLabel = (values: readonly string[]): FilterOption[] => values.map((value) => ({ value, label: value }));

const branchOptions = (refs: Answer): FilterOption[] => sameAsLabel(refs.branches || []);

/** What a qualifier's menu offers at once. The branches are read after it opens. */
function filterOptions(data: RepoData, key: string): FilterOption[] {
  if (key === 'workflow') return sameAsLabel((data.workflows.data?.workflows || []).map((w) => w.name));
  if (key === 'event') return sameAsLabel(AM.EVENTS);
  if (key === 'is') return AM.STATUS_FILTERS.map((s) => ({ value: s.value, label: s.label }));
  if (key === 'actor') return sameAsLabel(actorsOf(data));
  return [];
}

const FILTER_TITLES: Record<string, string> = { workflow: 'Filter by workflow', event: 'Filter by event', is: 'Filter by status', branch: 'Filter by branch', actor: 'Filter by actor' };

/** The menus that set one qualifier of the search: Workflow, Event, Status, Branch, Actor. */
export async function actOpenFilterMenu(controller: ActionsTabController, button: HTMLElement, key: string): Promise<void> {
  const current = controller.current();
  if (!current) return;
  const { repo, data } = current;
  const parsed = AM.parseQuery(data.query) as Record<string, string | undefined>;
  const currentValue = parsed[key] || '';
  const choose = (value: string) => {
    data.query = AM.setQualifier(data.query, key, value);
    data.pageNo = 1;
    pageDeps.prCloseFilterMenu();
    controller.paintMain({ force: true });
    void controller.loadRuns();
  };
  const options = filterOptions(data, key);
  const store = new FilterMenuStore(options);
  const readRefs = (query: string | null) => actApi('getActionsRefs', controller.project.id, repo.path, actRemoteOpts(data, { query }));
  let timer: ReturnType<typeof setTimeout> | null = null;
  let menu: HTMLElement | null = null;
  const searchBranches = async (text: string) => {
    const refs = await readRefs(text || null);
    if (refs.ok && menu?.isConnected) store.paint(branchOptions(refs), text);
  };
  const onType = (text: string) => {
    if (key !== 'branch') {
      store.paint(options, text);
      return;
    }
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => void searchBranches(text), 250);
  };
  menu = pageDeps.prOpenCheckMenu(button, 'act-filter-menu', (m: HTMLElement) => {
    mountIsland(m, <FilterMenu store={store} title={FILTER_TITLES[key]} filterKey={key} currentValue={currentValue} onChoose={choose} onType={onType} />, { sync: true });
  });
  if (!menu) return;
  menu.querySelector<HTMLInputElement>('.act-menu-filter')?.focus();
  if (key === 'branch') {
    const refs = await readRefs(null);
    const field = menu.querySelector<HTMLInputElement>('.act-menu-filter');
    if (refs.ok && menu.isConnected) store.paint(branchOptions(refs), field?.value ?? '');
  }
}
