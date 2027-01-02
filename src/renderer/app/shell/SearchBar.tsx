// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The first row over the lists: the search field with its buttons inside, as VS Code's, then the order of the list and
// the button that adds to it. Over the projects and the sessions the field gives up its room until it has the focus.
import { SEARCH_OPTIONS } from '../../../../shared/src/list-search';
import { Icon } from '../../ui/Icon';
import { PICONS, mapIcon } from '../../ui/icons';
import { FIND_OPTION_ICONS } from '../../ui/find/find-icons';

/** The buttons in the field. "Search titles only" is in the other tabs too; the rest is for projects and sessions. */
function SearchOptions() {
  return (
    <span className="search-options" role="group" aria-label="How to search">
      {SEARCH_OPTIONS.map(([option, label]) =>
        option === 'titlesOnly' ? (
          <button key={option} id="search-titles-toggle" type="button" title={label} aria-label={label}>
            Tt
          </button>
        ) : (
          <button key={option} className="search-option" data-search-option={option} type="button" title={label} aria-label={label}>
            <Icon svg={FIND_OPTION_ICONS[option]} />
          </button>
        ),
      )}
    </span>
  );
}

function SearchBox() {
  return (
    <div id="search-box">
      <label className="search-lens" htmlFor="search-input" aria-label="Search">
        <Icon svg={PICONS.search(13)} />
      </label>
      <input id="search-input" type="text" placeholder="Search sessions..." aria-describedby="search-error" />
      <button id="search-clear" type="button" title="Clear search" aria-label="Clear search">
        {'×'}
      </button>
      <SearchOptions />
    </div>
  );
}

/** How the sessions are grouped, and how the agents of the Agents tab are ordered. */
function OrderSelects() {
  return (
    <>
      <select id="projects-group-select" title="Group the sessions by" aria-label="Group sessions by">
        <option value="time">Time</option>
        <option value="track">Track</option>
        <option value="state">State</option>
        <option value="next">Next step</option>
        <option value="launcher">Launched by</option>
      </select>
      <select id="agents-order-select" title="Order the agents by" aria-label="Order agents by">
        <option value="recent">Recent</option>
        <option value="name">Name</option>
      </select>
    </>
  );
}

export function SearchBar() {
  return (
    <div id="search-bar">
      <SearchBox />
      <OrderSelects />
      <button id="session-map-btn" className="bar-btn" type="button" aria-label="Session map" data-tip="Session map" data-window="session-map">
        <Icon svg={mapIcon(14)} />
      </button>
      <button id="proj-new-btn" className="bar-btn" type="button" title="New project" aria-label="New project">
        <Icon svg={PICONS.plus(14)} />
      </button>
      <p id="search-error" role="alert" hidden />
    </div>
  );
}
