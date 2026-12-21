// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the vm helpers (testing/*-vm.js) take, and the parts of the renderer modules they use: declarations only. The
// renderer modules are described here, not imported: the scripts' tsconfig does not compile JSX or the renderer.

/**
 * A function a helper stores, wraps and calls with whatever the test passes: its own parameters stay typed (a method's
 * parameters are bivariant).
 */
export type Fn = { fn(...args: unknown[]): unknown }['fn'];

/** A test's vm context (or a jsdom window): the page's globals by name, its own window among them. */
export type VmContext = Record<PropertyKey, unknown> & { window?: Record<PropertyKey, unknown> };

/** A result a wrapper waits for before it puts the globals back. */
export interface Waited {
  finally(done: () => void): unknown;
}

/** A menu's item as the helpers rebind its clicks. */
export interface MenuRow {
  [key: string]: unknown;
  onClick?: Fn;
  side?: { [key: string]: unknown; onClick?: Fn };
}

export interface MenuItem extends MenuRow {
  submenu?: MenuItem[];
}

/** An item of a menu of the sidebar's list, where a row may be left empty. */
export interface SparseMenuItem extends MenuRow {
  submenu?: (SparseMenuItem | null | undefined)[];
}

/** app/shell/state.ts. */
export interface StateModule {
  app: Record<string, unknown>;
  sessionMap(): Map<unknown, unknown>;
}

/** A module's page-deps.ts: the calls a page replaces, and what it has. */
export interface PageDepsModule {
  pageDeps: Record<string, unknown>;
  pageHas: Record<string, boolean>;
}

/** views/pull-requests/page-deps.ts: every member but PICONS is a page call. */
export interface PrPageDepsModule {
  pageDeps: Record<string, Fn>;
  pageHas: Record<string, boolean>;
}

export interface StoppedSessionModule {
  wrapSelectSession(wrap: (current: Fn) => Fn): void;
}

/** The names worktrees-list.ts's pure helpers keep for the tests. */
export type WorktreeHelper =
  | 'wtSortWorktrees' | 'wtFilterMatches' | 'wtMatches' | 'wtVisibleRepositories' | 'wtSessionsByWorktree' | 'wtShortPath'
  | 'wtGroupKey' | 'wtGroupSelected' | 'wtSelectionForGroup' | 'wtShownGroups' | 'wtTabRepos' | 'wtTabSelection' | 'wtGroupColors'
  | 'wtLabel' | 'wtPlural';

export type WorktreesListModule = Record<WorktreeHelper | 'wtRowPath' | 'wtListRows' | 'wtListModel', Fn> & {
  WT_SORT_ORDERS: unknown;
  WT_FILTERS: unknown;
  WT_START_OPTIONS: unknown;
};

export type WorktreesMenusModule = Record<
  'wtRowMenuItems' | 'wtRepoMenuItems' | 'wtRunningMenuItems' | 'wtSessionMenuItems', (...args: unknown[]) => MenuItem[]
> & { wtPickRepository: Fn };

export type WorktreesChangesModule = Record<'wtChangesVerdict' | 'wtChangesBodyHtml' | 'wtMergedListHtml' | 'wtPatternsText', Fn>;

export type WorktreesCreateModule = Record<'wtPreviewTemplate' | 'wtRefFolderName' | 'wtStartPointOptions', Fn>;

export interface WorktreesActionsModule {
  wtHomeDir(): unknown;
  wtTabState(key: string): unknown;
  createWorktreeActions(options: { tabState: Fn }): { openInGitGraph: Fn };
}

/** The state of the Worktrees tab a test hands to the list's builders. */
export type WorktreesTabState = Record<string, unknown> & {
  query?: unknown;
  filter?: unknown;
  settings?: { sortOrder?: unknown } | null;
  repositories?: unknown[];
  rows?: unknown;
};

/** The repository tabs, the git workspace and the graph renderer: their exports by the pages' names. */
export interface RepoTabsModule {
  [name: string]: Fn;
  gitRepoTabsHtml: Fn;
}

export interface WorkspaceModule {
  [name: string]: unknown;
  pageDeps?: Record<string, unknown>;
}

export interface ListEnvModule {
  setListEnv(env: object): object;
  setStandIns(lookup: ((name: string) => Fn | undefined) | null): ((name: string) => Fn | undefined) | null;
}
