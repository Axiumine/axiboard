// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The markup of list-switch.ts, between the search field and the lists.
import type { ReactElement, ReactNode } from 'react';
import { EMPTY_LABEL, LIST_VIEWS, type ListView } from '../../../../shared/src/one-list';

const VIEW_ICONS: Record<ListView, ReactElement> = {
  projects: (
    <>
      <rect width="20" height="14" x="2" y="7" rx="2" />
      <path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16" />
    </>
  ),
  agents: (
    <>
      <path d="M12 8V4H8" />
      <rect width="16" height="12" x="4" y="8" rx="2" />
      <path d="M2 14h2M20 14h2M15 13v2M9 13v2" />
    </>
  ),
  sessions: <path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" />,
};

function LineIcon({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  );
}

/** By project, by agent or all the sessions: an icon each, and the name of the one chosen, or of all where there is room. */
function ViewSwitch() {
  return (
    <div id="view-switch" className="list-seg" role="group" aria-label="How the list is shown">
      {LIST_VIEWS.map(([view, name]) => (
        <button key={view} type="button" data-view={view} title={name} aria-label={name}>
          <LineIcon>{VIEW_ICONS[view]}</LineIcon>
          <span className="list-seg-name">{name}</span>
        </button>
      ))}
    </div>
  );
}

/** The view, the filters of the sessions, and the projects without sessions: their number, and whether they are listed. */
function ListChoices() {
  return (
    <div id="list-choices">
      <ViewSwitch />
      <button type="button" id="list-filters-btn" title="Filters" aria-label="Filters" aria-controls="session-filters" hidden>
        <LineIcon>
          <path d="M3 6h18M7 12h10M10 18h4" />
        </LineIcon>
      </button>
      <label className="list-empties" id="empty-projects" hidden>
        <input type="checkbox" id="empty-projects-toggle" aria-label={EMPTY_LABEL} />
        <span id="empty-projects-count" />
        <span>empty</span>
      </label>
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
