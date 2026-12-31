// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sidebar of the main page's containers (Containers.tsx, which says how the markup is kept).
import { ListSwitch } from './ListSwitch';
import { SearchActions } from './SearchActions';
import { SidebarStrip } from './SidebarStrip';

/** Shows the sidebar again once it was collapsed. */
function SidebarExpandButton() {
  return (
    <button id="sidebar-expand-btn" title="Show sidebar">
      <svg stroke="currentColor" fill="currentColor" strokeWidth="0" viewBox="0 0 24 24" height="20" width="20" xmlns="http://www.w3.org/2000/svg">
        <path d="M18 3a3 3 0 0 1 2.995 2.824l.005 .176v12a3 3 0 0 1 -2.824 2.995l-.176 .005h-12a3 3 0 0 1 -2.995 -2.824l-.005 -.176v-12a3 3 0 0 1 2.824 -2.995l.176 -.005h12zm-3 2h-9a1 1 0 0 0 -.993 .883l-.007 .117v12a1 1 0 0 0 .883 .993l.117 .007h9v-14zm-5.387 4.21l.094 .083l2 2a1 1 0 0 1 .083 1.32l-.083 .094l-2 2a1 1 0 0 1 -1.497 -1.32l.083 -.094l1.292 -1.293l-1.292 -1.293a1 1 0 0 1 -.083 -1.32l.083 -.094a1 1 0 0 1 1.32 -.083z" />
      </svg>
    </button>
  );
}

/** The Sessions tab's combos: status, pinned and order. */
function SessionCombos() {
  return (
    <div className="session-filter-row">
      {'\n          '}
      <select id="session-status-select" className="session-filter-select" title="Show sessions by status" aria-label="Status">
        {'\n            '}
        <option value="all">All statuses</option>
        {'\n            '}
        <option value="running">Open</option>
        {'\n            '}
        <option value="attention">Needs you</option>
        {'\n            '}
        <option value="stopped">Closed</option>
        {'\n          '}
      </select>
      {'\n          '}
      <select id="session-pinned-select" className="session-filter-select" title="Show pinned or unpinned sessions" aria-label="Pinned">
        {'\n            '}
        <option value="all">Pinned or not</option>
        {'\n            '}
        <option value="pinned">Pinned</option>
        {'\n            '}
        <option value="unpinned">Not pinned</option>
        {'\n          '}
      </select>
      {'\n          '}
      <select id="session-order-select" className="session-filter-select" title="Order sessions by" aria-label="Order">
        {'\n            '}
        <option value="recent">Most recent first</option>
        {'\n            '}
        <option value="priority">{'Running & pinned first'}</option>
        {'\n          '}
      </select>
      {'\n        '}
    </div>
  );
}

/** Grouping by folders, the archive, the loading note and re-sort. */
function SessionToggles() {
  return (
    <div className="session-filter-row">
      {'\n          '}
      <label id="group-folders-label" title="List sessions under their folders">
        <input type="checkbox" id="group-folders-toggle" />
        <span>Group by folders</span>
      </label>
      {'\n          '}
      <button id="archive-toggle" title="Show archived sessions" />
      {'\n          '}
      <span id="loading-status" style={{ display: 'none' }} />
      {'\n          '}
      <button id="resort-btn" title="Re-sort sessions">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
        </svg>
      </button>
      {'\n        '}
    </div>
  );
}

/** The Sessions tab's combos, grouping, archive and re-sort. */
function SessionFilters() {
  return (
    <div id="session-filters">
      {'\n        '}
      <SessionCombos />
      {'\n        '}
      <SessionToggles />
      {'\n      '}
    </div>
  );
}

/** The tab strip. */
function SidebarHeader() {
  return (
    <div id="sidebar-header">
      {'\n      '}
      <SidebarStrip />
      {'\n    '}
    </div>
  );
}

/** The search field and what goes with it. */
function SearchBar() {
  return (
    <div id="search-bar">
      {'\n      '}
      <input id="search-input" type="text" placeholder="Search sessions..." />
      {'\n      '}
      <button id="search-clear" type="button" aria-label="Clear search">
        {'×'}
      </button>
      {'\n      '}
      <button id="search-titles-toggle" type="button" title="Search titles only" aria-label="Search titles only">
        Tt
      </button>
      {'\n      '}
      <select id="projects-group-select" title="Group each project's sessions by" aria-label="Group sessions by">
        {'\n        '}
        <option value="time">Time</option>
        {'\n        '}
        <option value="track">Track</option>
        {'\n        '}
        <option value="state">State</option>
        {'\n        '}
        <option value="next">Next step</option>
        {'\n        '}
        <option value="launcher">Launched by</option>
        {'\n      '}
      </select>
      {'\n      '}
      <select id="agents-order-select" title="Order the agents by" aria-label="Order agents by">
        {'\n        '}
        <option value="recent">Recent</option>
        {'\n        '}
        <option value="name">Name</option>
        {'\n      '}
      </select>
      {'\n    '}
    </div>
  );
}

/** The Files tab's and the Plans tab's filters. */
function FilterBars() {
  return (
    <>
      <div id="files-filters" style={{ display: 'none' }}>
        {'\n      '}
        <select id="files-filter-select" className="session-filter-select" title="Show the files of the list" aria-label="Show">
          {'\n        '}
          <option value="all">All files</option>
          {'\n        '}
          <option value="agents">Agent files</option>
          {'\n        '}
          <option value="opened">Opened files</option>
          {'\n      '}
        </select>
        {'\n    '}
      </div>
      {'\n    '}
      {'\n    '}
      <div id="plans-filters" style={{ display: 'none' }}>
        {'\n      '}
        <select id="plans-group-select" className="session-filter-select" title="Group the plans by" aria-label="Group plans by" />
        {'\n      '}
        <button id="plans-filter-btn" className="session-filter-select" type="button" title="Filter the plans" aria-label="Filter plans" aria-haspopup="menu">
          All plans
        </button>
        {'\n      '}
        <select id="plans-sort-select" className="session-filter-select" title="Sort the plans by" aria-label="Sort plans by" />
        {'\n    '}
      </div>
    </>
  );
}

/** The search's actions and what each tab lists. */
function SidebarContents() {
  return (
    <>
      <SearchActions />
      {'\n    '}
      <div id="sidebar-content" />
      {'\n    '}
      <div id="agents-content" style={{ display: 'none' }} />
      {'\n    '}
      <div id="projects-content" style={{ display: 'none' }} />
      {'\n    '}
      {'\n    '}
      <div id="donate-bar" hidden />
      {'\n    '}
      <div id="plans-content" style={{ display: 'none' }} />
      {'\n    '}
      <div id="stats-content" style={{ display: 'none' }}>
        {'\n      '}
        <div className="plans-empty">Click the Stats tab to view activity heatmap.</div>
        {'\n    '}
      </div>
      {'\n    '}
      <div id="memory-content" style={{ display: 'none' }} />
    </>
  );
}

/** The sidebar: its header, search, filters and lists. */
export function Sidebar() {
  return (
    <div id="sidebar">
      {'\n    '}
      <SidebarExpandButton />
      {'\n    '}
      <SidebarHeader />
      {'\n    '}
      <div id="needs-you" />
      {'\n    '}
      <SearchBar />
      {'\n    '}
      <ListSwitch />
      {'\n    '}
      <SessionFilters />
      {'\n    '}
      {'\n    '}
      <FilterBars />
      {'\n    '}
      <SidebarContents />
      {'\n    '}
      {'\n    '}
    </div>
  );
}
