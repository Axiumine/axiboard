// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the New project dialog scenarios (new-project.fixtures.ts) drive: the calls on both sides, and the page around the dialog.

// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The scenarios the New project dialog is captured and compared with: made-up
// demo data and the steps to drive the dialog (open it, type, tick, choose,
// click, press Escape or Enter), written once against an abstract Driver. The
// legacy capture (new-project.capture.test.ts) runs them on showNewProjectDialog
// of projects-view.js and writes the goldens; the React twin
// (src/renderer/views/new-project/new-project.golden.test.tsx) runs the same
// steps and must match them.
//
// What the dialog reaches outside itself (projectsUi, activeTab, setProjectTab,
// saveProjectsUi, loadProjects, showProjectOverview, the Projects sidebar tab,
// alert) is stubbed by makeHost, which records it as effects.

export interface DemoFolder {
  path: string;
  mode?: string | null;
}

interface OpenOptions {
  name?: string;
  folders?: DemoFolder[];
}

/** What a scenario needs from the page around the dialog. */
export interface PageSetup {
  /** The value of the legacy global activeTab. */
  activeTab?: string;
  /** False removes the Projects sidebar tab from the page. */
  projectsTab?: boolean;
}

/** What a scenario drives: the same calls on the legacy page and on the React twin. */
export interface Driver {
  setup(setup: PageSetup): void;
  /** Opens the dialog (and waits for the function to return). */
  open(options?: OpenOptions): Promise<void>;
  /** Clicks the `nth` match of the selector (default the first). */
  click(selector: string, nth?: number): Promise<void>;
  input(selector: string, value: string, nth?: number): Promise<void>;
  /** Ticks or unticks a checkbox the way a click does. */
  check(selector: string, on: boolean, nth?: number): Promise<void>;
  keydown(selector: string, key: string): Promise<void>;
  focus(selector: string): Promise<void>;
  /** Runs a step (releasing a deferred answer) the way an interaction does. */
  act(fn: () => void): Promise<void>;
  settle(): Promise<void>;
  /** Records the dialog's HTML, the api calls, effects and alerts since the last snap, the focused element. */
  snap(label: string): void;
}

export interface Built {
  /** Canned answers of window.api (fresh for each run). */
  results: Record<string, unknown>;
  run: (d: Driver) => Promise<void>;
}

interface Host {
  projectsUi: { selectedProjectId: string | null };
  activeTab: string;
  setProjectTab(id: unknown, tab: unknown): void;
  saveProjectsUi(): void;
  loadProjects(): Promise<void>;
  showProjectOverview(): void;
}

/** The legacy globals the dialog calls after Create, recording what they were asked. */
export function makeHost(effects: unknown[]): Host {
  return {
    projectsUi: { selectedProjectId: 'p-old' },
    activeTab: 'sessions',
    setProjectTab(id, tab) {
      effects.push({ setProjectTab: [id, tab] });
    },
    saveProjectsUi() {
      effects.push({ saveProjectsUi: true });
    },
    async loadProjects() {
      effects.push({ loadProjects: 'start' });
      await Promise.resolve();
      effects.push({ loadProjects: 'done' });
    },
    showProjectOverview() {
      effects.push({ showProjectOverview: true });
    },
  };
}

/** The page the dialog opens in: the Projects sidebar tab it may click. */
export const PAGE_BODY = '<button class="sidebar-tab" data-tab="projects">Projects</button>';
