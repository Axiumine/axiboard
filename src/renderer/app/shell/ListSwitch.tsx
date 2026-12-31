// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The markup of list-switch.ts, between the search field and the lists.

/** By project or all the sessions, the projects without sessions, the filters and a new session. */
function ListChoices() {
  return (
    <div id="list-choices">
      <div className="list-choices-row">
        <div id="view-switch" className="list-seg" role="group" aria-label="How the list is shown">
          <button type="button" data-view="projects">
            By project
          </button>
          <button type="button" data-view="sessions">
            All sessions
          </button>
        </div>
        <button type="button" id="list-filters-btn" aria-controls="session-filters" hidden>
          Filters
        </button>
      </div>
      <label className="list-empties">
        <input type="checkbox" id="empty-projects-toggle" />
        <span id="empty-projects-label" />
        <span id="empty-projects-count" />
      </label>
      <button type="button" id="new-session-btn" hidden>
        + New session
      </button>
    </div>
  );
}

/** Files or Plans. The buttons are tabs of the sidebar, as the shortcuts and the back button press them. */
function FilesSwitch() {
  return (
    <div id="files-switch" className="list-seg" role="group" aria-label="Files or plans" hidden>
      <button type="button" className="sidebar-tab" data-tab="memory">
        Files <span id="files-switch-count" />
      </button>
      <button type="button" className="sidebar-tab" data-tab="plans">
        Plans <span id="plans-switch-count" />
      </button>
    </div>
  );
}

export function ListSwitch() {
  return (
    <div id="list-switch">
      <ListChoices />
      <FilesSwitch />
    </div>
  );
}
