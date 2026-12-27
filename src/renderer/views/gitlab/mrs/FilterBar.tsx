// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Over the list: the search box, the filter menus, and the tabs of open, merged, closed and all merge requests with how
// many each holds.
import type { ReactElement } from 'react';
import { PICONS } from '../../../ui/icons';
import { Icon, Svg } from '../../issues/parts';
import type { MrsController } from './controller';
import { openFilter } from './filter-menus';
import { STATE_TABS, anyOn, isOn } from './filters';
import type { FilterKey } from './filters';
import type { MrsData } from './model';

const BUTTONS: readonly [key: FilterKey, label: string][] = [
  ['author', 'Author'],
  ['assignee', 'Assignee'],
  ['reviewer', 'Reviewer'],
  ['labels', 'Labels'],
  ['milestone', 'Milestone'],
  ['target', 'Target branch'],
  ['draft', 'Draft'],
  ['sort', 'Sort'],
];

function SearchBox({ ctl, search }: Readonly<{ ctl: MrsController; search: string }>): ReactElement {
  return (
    <label className="pr-search iss-search" title="Words of the title or the description; Enter searches">
      <Icon name="search" size={12} />
      <input
        // A search that was cleared is a new box, with the new text.
        key={search}
        type="search"
        id="mr-search"
        defaultValue={search}
        placeholder="Search merge requests"
        autoComplete="off"
        spellCheck={false}
        aria-label="Search merge requests"
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            ctl.setFilters({ search: event.currentTarget.value.trim() });
          }
        }}
      />
    </label>
  );
}

const countText = (count: number | null): string => (count === null ? '' : `${count} `);

export function FilterBar({ ctl, data }: Readonly<{ ctl: MrsController; data: MrsData }>): ReactElement {
  const { filters } = data;
  return (
    <>
      <div className="iss-filters">
        <SearchBox ctl={ctl} search={filters.search} />
        {BUTTONS.map(([key, label]) => (
          <button key={key} type="button" className={`ws-btn ws-btn--sm pr-filter-btn${isOn(filters, key) ? ' is-on' : ''}`} id={`mr-filter-${key}`} aria-haspopup="menu" onClick={(event) => openFilter(ctl, key, event.currentTarget)}>
            <span>{label}</span>
            <Icon name="chevronDown" size={10} />
          </button>
        ))}
        {anyOn(filters) ? (
          <button type="button" className="pr-link-btn" id="mr-clear" onClick={() => ctl.clear()}>
            Clear filters
          </button>
        ) : null}
      </div>
      <div className="iss-state-tabs">
        {STATE_TABS.map(([state, label]) => (
          <button key={state} type="button" className={`iss-state-tab${filters.state === state ? ' on' : ''}`} id={`mr-tab-${state}`} onClick={() => ctl.setState(state)}>
            <Svg className="iss-icon" html={PICONS.merge(12)} />
            {`${countText(data.counts[state])}${label}`}
          </button>
        ))}
      </div>
    </>
  );
}
