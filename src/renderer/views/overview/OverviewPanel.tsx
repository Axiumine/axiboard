// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Session Overview's panel, as markup: the Sessions tab's controls (the
// buttons, the search, which sessions, the filters, the sort, the groups and
// the layout), in the order and with the classes session-overview-panel.css
// styles. Formerly the OVP_TEMPLATE string session-overview-panel.js wrote with
// innerHTML. The lists the controls offer come in as props; what each control
// shows (its value, what is hidden or off) and what it does are the
// controller's (panel.ts): it sets them on these elements and listens to them,
// as it did on the elements the template made.
import type { ReactElement } from 'react';

/** `[value, label]` pairs of a select. */
export type Choice = readonly [string, string];

export interface OverviewPanelProps {
  statusFilters: readonly Choice[];
  pinFilters: readonly Choice[];
  periods: readonly Choice[];
  layouts: readonly Choice[];
  /** The sorts and groupings: a project's have no project to sort or group by. */
  sorts: readonly Choice[];
  groups: readonly Choice[];
  /** The CLI boxes: the switched-on CLIs, Terminal, and any already chosen. */
  clis: readonly Choice[];
  /** The Place select: its first option, then the projects and folders that hold sessions. */
  place: { all: string; projects: readonly Choice[]; folders: readonly Choice[] };
  /** The agents of the sessions, and any already chosen; no Agent select without one. */
  agents?: readonly Choice[];
  /** The limits of the number fields and the sliders, as strings (OVERVIEW_LIMITS). */
  limits: Record<'n' | 'cols' | 'rows' | 'cardWidth' | 'cardHeight', readonly [string, string]>;
}

const WHICH: readonly Choice[] = [
  ['first', 'First'],
  ['last', 'Last'],
  ['all', 'All'],
];

function Options({ list }: Readonly<{ list: readonly Choice[] }>): ReactElement {
  return (
    <>
      {list.map(([value, label]) => (
        <option key={value} value={value}>
          {label}
        </option>
      ))}
    </>
  );
}

function Seg({ pref, label, buttons }: Readonly<{ pref: string; label: string; buttons: readonly Choice[] }>): ReactElement {
  return (
    <div className="ovp-seg" data-pref={pref} role="group" aria-label={label}>
      {buttons.map(([value, text]) => (
        <button key={value} type="button" data-value={value}>
          {text}
        </button>
      ))}
    </div>
  );
}

function CliBoxes({ clis }: Readonly<Pick<OverviewPanelProps, 'clis'>>): ReactElement {
  return (
    <div className="ovp-field">
      <span>CLI</span>
      <div className="ovp-clis" role="group" aria-label="CLI">
        {clis.map(([id, text]) => (
          <label key={id} className="ovp-check ovp-cli">
            <input type="checkbox" value={id} />
            <span>{text}</span>
          </label>
        ))}
      </div>
    </div>
  );
}

function PlaceField({ place }: Readonly<Pick<OverviewPanelProps, 'place'>>): ReactElement {
  return (
    <label className="ovp-field ovp-place-field">
      <span>Place</span>
      <select className="session-filter-select ovp-place">
        <option value="all">{place.all}</option>
        {place.projects.length ? (
          <optgroup label="Projects">
            <Options list={place.projects} />
          </optgroup>
        ) : null}
        {place.folders.length ? (
          <optgroup label="Folders">
            <Options list={place.folders} />
          </optgroup>
        ) : null}
      </select>
    </label>
  );
}

function CardSizes({ limits }: Readonly<Pick<OverviewPanelProps, 'limits'>>): ReactElement {
  return (
    <>
      <label className="ovp-field">
        <span>Card width</span>
        <span className="ovp-slider">
          <input type="range" className="ovp-card-width" step="10" min={limits.cardWidth[0]} max={limits.cardWidth[1]} />
          <output className="ovp-card-width-value"></output>
        </span>
      </label>
      <label className="ovp-field">
        <span>Card height</span>
        <span className="ovp-slider">
          <input type="range" className="ovp-card-height" step="10" min={limits.cardHeight[0]} max={limits.cardHeight[1]} />
          <output className="ovp-card-height-value"></output>
        </span>
      </label>
    </>
  );
}

function SearchField(): ReactElement {
  return (
    <div className="ovp-search-field">
      <input type="text" className="ovp-search-input" placeholder="Search sessions..." aria-label="Search sessions" spellCheck={false} autoComplete="off" />
      <button type="button" className="ovp-search-clear" aria-label="Clear search" title="Clear search" hidden>
        {'×'}
      </button>
    </div>
  );
}

function MessageOptions({ limits }: Readonly<Pick<OverviewPanelProps, 'limits'>>): ReactElement {
  return (
    <div className="ovp-row ovp-messages-row">
      <label className="ovp-check">
        <input type="checkbox" className="ovp-in-messages" />
        <span>Search in messages</span>
      </label>
      <select className="session-filter-select ovp-which" aria-label="Which messages" title="Which messages to search">
        <Options list={WHICH} />
      </select>
      <input type="number" className="ovp-number ovp-n" aria-label="How many messages" title="How many messages" min={limits.n[0]} max={limits.n[1]} />
    </div>
  );
}

function SearchResults(): ReactElement {
  return (
    <div className="ovp-results" hidden>
      <span className="ovp-results-count"></span>
      <button type="button" className="ovp-small-btn ovp-restore" title="Bring back what was left out of this search" hidden></button>
      <button type="button" className="ovp-small-btn ovp-stop" title="Stop the running sessions the search shows" hidden></button>
    </div>
  );
}

function SearchSection({ limits }: Readonly<Pick<OverviewPanelProps, 'limits'>>): ReactElement {
  return (
    <section className="ovp-section">
      <div className="ovp-title">Search</div>
      <SearchField />
      <MessageOptions limits={limits} />
      <SearchResults />
    </section>
  );
}

function SessionsSection(): ReactElement {
  return (
    <section className="ovp-section">
      <div className="ovp-title">Sessions</div>
      <label className="ovp-check">
        <input type="checkbox" className="ovp-include-closed" />
        <span>Include closed</span>
      </label>
      <label className="ovp-check ovp-archived-check">
        <input type="checkbox" className="ovp-show-archived" />
        <span>Show archived</span>
      </label>
    </section>
  );
}

type FilterProps = Readonly<Pick<OverviewPanelProps, 'statusFilters' | 'pinFilters' | 'periods' | 'clis' | 'place' | 'agents'>>;

function AgentField({ agents }: Readonly<{ agents: readonly Choice[] }>): ReactElement {
  return (
    <label className="ovp-field">
      <span>Agent</span>
      <select className="session-filter-select ovp-agent">
        <option value="">All agents</option>
        <Options list={agents} />
      </select>
    </label>
  );
}

type SelectFieldProps = Readonly<{ label: string; name: string; list: readonly Choice[] }>;

function SelectField({ label, name, list }: SelectFieldProps): ReactElement {
  return (
    <label className="ovp-field">
      <span>{label}</span>
      <select className={`session-filter-select ${name}`}>
        <Options list={list} />
      </select>
    </label>
  );
}

function ResetFilters(): ReactElement {
  return (
    <button type="button" className="ovp-link ovp-reset-filters">
      Reset filters
    </button>
  );
}

function FilterSection({ statusFilters, pinFilters, periods, clis, place, agents }: FilterProps): ReactElement {
  return (
    <section className="ovp-section">
      <div className="ovp-title">Filter</div>
      <SelectField label="Status" name="ovp-status" list={statusFilters} />
      <SelectField label="Pinned" name="ovp-pinned" list={pinFilters} />
      <CliBoxes clis={clis} />
      <SelectField label="Period" name="ovp-period" list={periods} />
      <PlaceField place={place} />
      {agents?.length ? <AgentField agents={agents} /> : null}
      <ResetFilters />
    </section>
  );
}

function SortSection({ sorts }: Readonly<Pick<OverviewPanelProps, 'sorts'>>): ReactElement {
  return (
    <section className="ovp-section">
      <div className="ovp-title">Sort</div>
      <div className="ovp-row">
        <select className="session-filter-select ovp-sort" aria-label="Sort by">
          <Options list={sorts} />
        </select>
        <button type="button" className="ovp-icon-btn ovp-dir" title="Reverse order" aria-label="Reverse order" aria-pressed="false">
          {'↑↓'}
        </button>
      </div>
    </section>
  );
}

function GroupSection({ groups }: Readonly<Pick<OverviewPanelProps, 'groups'>>): ReactElement {
  return (
    <section className="ovp-section">
      <div className="ovp-title">Group</div>
      <select className="session-filter-select ovp-group" aria-label="Group by">
        <Options list={groups} />
      </select>
      <Seg
        pref="display"
        label="Groups as"
        buttons={[
          ['sections', 'Sections'],
          ['carousels', 'Carousels'],
        ]}
      />
      <Seg
        pref="axis"
        label="Carousels go"
        buttons={[
          ['across', 'Across'],
          ['down', 'Down'],
        ]}
      />
      <Seg
        pref="fit"
        label="Cards in a carousel"
        buttons={[
          ['fit', 'Fit'],
          ['scroll', 'Scroll'],
        ]}
      />
    </section>
  );
}

function LayoutSection({ layouts, limits }: Readonly<Pick<OverviewPanelProps, 'layouts' | 'limits'>>): ReactElement {
  return (
    <section className="ovp-section">
      <div className="ovp-title">Layout</div>
      <select className="session-filter-select ovp-layout" aria-label="Layout">
        <Options list={layouts} />
      </select>
      <label className="ovp-field ovp-cols-field">
        <span>Columns</span>
        <input type="number" className="ovp-number ovp-cols" min={limits.cols[0]} max={limits.cols[1]} />
      </label>
      <label className="ovp-field ovp-rows-field">
        <span>Rows</span>
        <input type="number" className="ovp-number ovp-rows" min={limits.rows[0]} max={limits.rows[1]} />
      </label>
      <CardSizes limits={limits} />
      <button type="button" className="ovp-link ovp-reset-view">
        Reset view
      </button>
    </section>
  );
}

export function OverviewPanel(props: Readonly<OverviewPanelProps>): ReactElement {
  const { limits } = props;
  return (
    <>
      <div className="ovp-actions">
        <div className="ovp-row">
          <button type="button" className="ovp-btn ovp-new" title="Start a session">
            + New session
          </button>
          <button type="button" className="ovp-btn ovp-resort" title="Put the cards in the chosen order">
            Re-sort
          </button>
        </div>
      </div>
      <SearchSection limits={limits} />
      <SessionsSection />
      <FilterSection {...props} />
      <SortSection sorts={props.sorts} />
      <GroupSection groups={props.groups} />
      <LayoutSection layouts={props.layouts} limits={limits} />
    </>
  );
}

export { AgentField, CliBoxes, GroupSection, LayoutSection, MessageOptions, PlaceField, ResetFilters, SearchField, SearchResults, SelectField, SessionsSection, SortSection };
