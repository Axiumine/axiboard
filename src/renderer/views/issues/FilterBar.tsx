// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Over the list, as GitHub's: the search box (GitHub's own query, `is:open label:bug`), the filter menus, and
// the tabs of open and closed issues with how many each holds.
import type { ReactElement } from 'react';
import { DEFAULT_QUERY, isDefaultQuery, withState } from '../../../common/issue-query';
import { PICONS } from '../../ui/icons';
import type { IssuesController } from './controller';
import { filterValues, openFilter, stateTab } from './filters';
import type { FilterKey } from './filters';
import type { IssuesRepoData } from './model';
import { Icon, Svg } from './parts';

const BUTTONS: readonly [key: FilterKey, label: string][] = [
  ['author', 'Author'],
  ['label', 'Labels'],
  ['milestone', 'Milestones'],
  ['assignee', 'Assignees'],
  ['sort', 'Sort'],
];

function SearchBox({ ctl, path, query }: Readonly<{ ctl: IssuesController; path: string; query: string }>): ReactElement {
  return (
    <label className="pr-search iss-search" title="GitHub's own search: words, and qualifiers such as is:open, is:closed, author:, label:, assignee:, milestone:, no:label, sort:updated-desc">
      <Icon name="search" size={12} />
      <input
        // A query that a menu changed is a new box, with the new text.
        key={query}
        type="search"
        id="iss-search"
        defaultValue={query}
        placeholder="Search issues"
        autoComplete="off"
        spellCheck={false}
        aria-label="Search issues"
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            ctl.setQuery(path, event.currentTarget.value.trim());
          }
        }}
      />
    </label>
  );
}

export function FilterBar({ ctl, path, data }: Readonly<{ ctl: IssuesController; path: string; data: IssuesRepoData }>): ReactElement {
  const { query } = data;
  const tab = stateTab(query);
  const stateButton = (state: 'open' | 'closed', count: number): ReactElement => (
    <button type="button" className={`iss-state-tab${tab === state ? ' on' : ''}`} id={`iss-tab-${state}`} onClick={() => ctl.setQuery(path, withState(query, state))}>
      <Svg className="iss-icon" html={PICONS.check(12)} />
      {`${count} ${state === 'open' ? 'Open' : 'Closed'}`}
    </button>
  );
  return (
    <>
      <div className="iss-filters">
        <SearchBox ctl={ctl} path={path} query={query} />
        {BUTTONS.map(([key, label]) => (
          <button key={key} type="button" className={`ws-btn ws-btn--sm pr-filter-btn${filterValues(query, key).length ? ' is-on' : ''}`} id={`iss-filter-${key}`} aria-haspopup="menu" onClick={(event) => openFilter(ctl, path, key, event.currentTarget)}>
            <span>{label}</span>
            <Icon name="chevronDown" size={10} />
          </button>
        ))}
        {isDefaultQuery(query) ? null : (
          <button type="button" className="pr-link-btn" id="iss-clear" onClick={() => ctl.setQuery(path, DEFAULT_QUERY)}>
            Clear filter
          </button>
        )}
      </div>
      <div className="iss-state-tabs">
        {stateButton('open', data.openCount)}
        {stateButton('closed', data.closedCount)}
      </div>
    </>
  );
}
