// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Projects view's UI state (legacy projectsUi) and the constants beside it.
import { installBridge } from '../../state/bridge';
import type { ProjectsUi } from './types';

const parse = <T>(storage: () => string | null, fallback: T): T => {
  try {
    return JSON.parse(storage() || '{}') as T;
  } catch {
    return fallback;
  }
};

// The sidebar's open drawers outlive a restart, so they live in localStorage; the
// rest of the state stays in sessionStorage. Storage may be unavailable.
const readKept = (key: string): string | null => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const writeKept = (key: string, value: string | null): void => {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    /* storage may be unavailable */
  }
};

/** The signal (state.signals) of another project being selected. */
export const SELECTED_PROJECT = 'selectedProject';

/** `ui`, telling SELECTED_PROJECT whenever its selected project is written. */
function tellingSelection(ui: ProjectsUi): ProjectsUi {
  let selected = ui.selectedProjectId;
  return Object.defineProperty(ui, 'selectedProjectId', {
    get: () => selected,
    set: (id: ProjectsUi['selectedProjectId']) => {
      selected = id;
      installBridge().state.signals.notify(SELECTED_PROJECT);
    },
  });
}

/** A fresh state, read from the window's storage as the page starts. */
export function createProjectsUi(): ProjectsUi {
  return tellingSelection({
    selectedProjectId: sessionStorage.getItem('projects.selected') || null,
    // Each project owns its runtime-only navigation state. Nothing here is
    // persisted: projects start on their Overview tab after an app restart.
    // sessionId is the session the Session tab shows; it outlives a switch to
    // another tab so the Session tab can bring it back.
    navigationByProject: new Map(), // projectId -> { tab, sessionId }
    trackByProject: parse(() => sessionStorage.getItem('projects.track'), {}),
    // How every drawer groups its sessions: 'time', 'track' or 'state'. One
    // choice for all projects, set from the combo beside the search field.
    groupMode: (() => {
      try {
        return localStorage.getItem('projects.groupMode') || 'time';
      } catch {
        return 'time';
      }
    })(),
    // projectId -> true while its sessions drawer is open in the sidebar. Kept
    // across a reload of the window and across a restart.
    expandedProjects: parse(() => readKept('projects.expanded'), {}),
    // While a search runs, drawers with matching sessions open by themselves.
    // A chevron click during the search wins over that: projectId -> open.
    searchDrawerOverride: new Map(),
    // The "No project" row: open, and which of its folders the user folded or unfolded.
    otherOpen: readKept('projects.otherOpen') === '1',
    otherFolders: {}, // projectPath -> true (open) / false (closed)
    expandedLists: {},
    // True while the Session tab is on screen: the terminal sits under the page header.
    working: false,
    doneOpen: false,
    snoozedOpen: false,
    // `${projectId}:${trackKey}` -> true while a done track's card is expanded.
    // Done cards collapse to their heading; this is the user peeking inside.
    doneCardsOpen: {},
    // Ids of the projects the list last showed as snoozed. The session poll
    // compares against it to notice a snoozed project raising its hand.
    snoozedKey: '',
    // 'pane:<projectId>' or 'card:<projectId>:<trackKey>' -> true while its archived list is open
    archivedOpen: parse(() => sessionStorage.getItem('projects.archivedOpen'), {}),
    files: new Map(), // `${projectId}:${name}` -> { content, at }
    git: new Map(), // projectId -> { at, byPath } from get-project-git-status
  });
}

/** Writes the state that outlives a reload (legacy saveProjectsUi). */
export function saveProjectsUi(ui: ProjectsUi): void {
  if (ui.selectedProjectId) sessionStorage.setItem('projects.selected', ui.selectedProjectId);
  else sessionStorage.removeItem('projects.selected');
  // Tab selection belongs to each project and intentionally resets on restart.
  sessionStorage.removeItem('projects.tab');
  sessionStorage.setItem('projects.track', JSON.stringify(ui.trackByProject));
  try {
    localStorage.setItem('projects.groupMode', ui.groupMode);
  } catch {
    /* storage may be unavailable */
  }
  sessionStorage.setItem('projects.archivedOpen', JSON.stringify(ui.archivedOpen));
  writeKept('projects.expanded', JSON.stringify(ui.expandedProjects));
  writeKept('projects.otherOpen', ui.otherOpen ? '1' : null);
}

export const PROJECT_WORKSPACE_TABS: ReadonlySet<string> = new Set(['overview', 'session', 'sessions', 'workboard', 'plan', 'todos', 'files', 'git', 'hg', 'queue', 'factory', 'activity', 'knowledge', 'env', 'settings']);
// The two tabs drawn from the project's plan data (get-project-plan): the phases and the todos.
export const PLAN_TABS: ReadonlySet<string> = new Set(['plan', 'todos']);

export const GROUP_STATE_ORDER: readonly string[] = ['attention', 'running', 'subagent', 'awaiting', 'ready', 'idle'];
export const GROUP_STATE_LABEL: Readonly<Record<string, string>> = { running: 'Working', subagent: 'A subagent is working', awaiting: 'Awaiting', ready: 'Finished, not read yet', attention: 'Needs you', idle: 'Open', woke: 'Back from snooze' };
// Every class a project dot can carry: the session states plus the woke marker.
export const PROJECT_DOT_STATES: readonly string[] = [...GROUP_STATE_ORDER, 'woke'];
