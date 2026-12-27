// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Over the list: the search box, the filter menus, and the tabs of open, closed and all issues with how many each
// holds for the filter.
import type { ReactElement } from 'react';
import { defaultFilter, isDefaultFilter } from '../../../../common/gitlab-issue-filter';
import type { StateFilter } from '../../../../common/gitlab-issue-filter';
import type { IssuesController } from './controller';
import { filterOn, openFilter } from './filters';
import type { FilterKey } from './filters';
import { Icon, Svg } from './parts';
import { PICONS } from '../../../ui/icons';

const BUTTONS: readonly [key: FilterKey, label: string][] = [
  ['author', 'Author'],
  ['label', 'Labels'],
  ['milestone', 'Milestones'],
  ['assignee', 'Assignees'],
  ['confidential', 'Confidential'],
  ['sort', 'Sort'],
];

function SearchBox({ ctl, search }: Readonly<{ ctl: IssuesController; search: string }>): ReactElement {
  return (
    <label className="pr-search iss-search" title="Words of the title or the description">
      <Icon name="search" size={12} />
      <input
        // A search that a menu changed is a new box, with the new text.
        key={search}
        type="search"
        id="iss-search"
        defaultValue={search}
        placeholder="Search issues"
        autoComplete="off"
        spellCheck={false}
        aria-label="Search issues"
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            ctl.setFilter({ ...ctl.data.filter, search: event.currentTarget.value.trim() });
          }
        }}
      />
    </label>
  );
}

/** The count a tab shows: nothing while GitLab has not said. */
const countText = (count: number | null): string => (count === null ? '' : `${count} `);

export function FilterBar({ ctl }: Readonly<{ ctl: IssuesController }>): ReactElement {
  const { filter, openCount, closedCount } = ctl.data;
  const total = openCount === null || closedCount === null ? null : openCount + closedCount;
  const stateButton = (state: StateFilter, label: string, count: number | null): ReactElement => (
    <button type="button" className={`iss-state-tab${filter.state === state ? ' on' : ''}`} id={`iss-tab-${state}`} onClick={() => ctl.setState(state)}>
      <Svg className="iss-icon" html={PICONS.check(12)} />
      {`${countText(count)}${label}`}
    </button>
  );
  return (
    <>
      <div className="iss-filters">
        <SearchBox ctl={ctl} search={filter.search} />
        {BUTTONS.map(([key, label]) => (
          <button key={key} type="button" className={`ws-btn ws-btn--sm pr-filter-btn${filterOn(filter, key) ? ' is-on' : ''}`} id={`iss-filter-${key}`} aria-haspopup="menu" onClick={(event) => openFilter(ctl, key, event.currentTarget)}>
            <span>{label}</span>
            <Icon name="chevronDown" size={10} />
          </button>
        ))}
        {isDefaultFilter(filter) ? null : (
          <button type="button" className="pr-link-btn" id="iss-clear" onClick={() => ctl.setFilter({ ...defaultFilter(), state: filter.state })}>
            Clear filter
          </button>
        )}
      </div>
      <div className="iss-state-tabs">
        {stateButton('opened', 'Open', openCount)}
        {stateButton('closed', 'Closed', closedCount)}
        {stateButton('all', 'All', total)}
      </div>
    </>
  );
}
