// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
/// <reference lib="dom" />
// The R18b pages and scenarios (closed cards, groups, pan, the Sessions tab), on top of r18a's Overview page: what
// their window has beyond r18a's, and the pages as the scenarios drive them.
import type { MenuItem, OverviewWindow, PageDocument, PageElement, PageEnv, PageProject, PageSession } from '../r18a/types';

export type { MenuItem, OverviewWindow, PageDocument, PageElement, PageProject, PageSession };
export type Golden = import('../types').Golden;

/** A folder the Groups stand-ins answer about. */
export type GroupFolder = { projectPath: string; folder?: string; sessions?: unknown[]; hasTaskFile?: boolean };

declare module '../r18a/types' {
  interface PageSession {
    projectId?: string;
    archived?: number | boolean;
    slug?: string;
  }
  interface PageEntry {
    shadow?: object | null;
  }
  interface PageEnv<W> {
    window: W;
    console: { level: string; args: string[] }[];
  }
  interface MenuItem {
    hint?: string;
  }
  interface LaunchPlace {
    sessions?: unknown[];
  }
  interface OverviewWindow {
    Promise: PromiseConstructor;
    PointerEvent: typeof PointerEvent;
    WheelEvent: typeof WheelEvent;
    overviewPanAxis(delta: number, offset: number, scrollers: { scrollLeft?: number; scrollTop?: number }[], prop: 'scrollLeft' | 'scrollTop'): number;
    clampOverviewPan(offset: number, size: number): number;
    // The stand-ins of groups-scenarios.js.
    findProject(path: string): GroupFolder | null;
    runningTaskCount(folder: GroupFolder): number;
    showTaskPopover(folder: GroupFolder, anchor: Element): unknown;
    schedulesForFolder(path: string): string[];
    scheduleMenuItems(list: string[], options: { cwd: string }): { label: string }[];
    showScheduleDialog(options: unknown): unknown;
    openSettingsViewer(kind: string, path: string): unknown;
    archiveFolderSessions(path: string): unknown;
    hideWorktree(path: string): unknown;
    projectMenuItems(project: { name: string }): { label: string }[];
    placeRepoWebLink: ((name: PageElement, path: string) => void) | undefined;
  }
}

export type OverviewOptions = NonNullable<Parameters<typeof import('../r18a/overview-page').loadOverviewPage>[1]>;

/** An answer of the canned `getSessionPreviews`. */
export type PreviewAnswer = (ids: string[]) => Promise<unknown>;

/** What loadOverviewPage (../r18a/overview-page.js) gives. */
export type OverviewPage<W = OverviewWindow> = {
  env: PageEnv<W>;
  w: W;
  doc: PageDocument;
  log: string[];
  snap(selector?: string): Record<string, unknown>;
  htmlOf(selector: string): string;
  ids: string[];
  short(id: string | null | undefined): string | undefined;
  card(id: string): PageElement;
  geometry: { cols: number; width: number; height: number };
  terminals(): Record<string, string>;
  legacy: boolean;
};

export type AddStep = (name: string, extra?: object, selector?: string) => void;

export type Scenario = (golden: Golden) => Promise<object>;

/** Takes a scenario's page; `W` is its window. */
export type Body<P> = (page: P, add: AddStep) => Promise<void>;

/** A project, or its id, as sessions-tab.js takes it. */
export type ProjectRef = PageProject | string | null;

/** The window of the Sessions tab's page: the Overview's, with sessions-tab.js and what projects-view.js gives it. */
export type SessionsTabWindow = OverviewWindow & {
  projectsUi: OverviewWindow['projectsUi'] & { working: boolean };
  chatHostSource: { load: (() => Promise<{ mountChatHost(element: Element): { setSession(id: string | null): void; dispose(): void } }>) | null };
  tileState: { tree: unknown };
  lastAddOptions: unknown;
  sessionsTabMode(project: ProjectRef): string;
  setSessionsTabMode(project: ProjectRef, mode: string): void;
  sessionsViewChoicesOn(prefs: object): number;
  showProjectCards(project: PageProject | null | undefined): void;
  showProjectTerminal(project: PageProject | null | undefined, sessionId?: string | null): void;
  showProjectChat(project: PageProject | null | undefined, sessionId?: string | null): void;
  syncSessionsBar(): void;
  enterWorking(project: PageProject, session: Partial<PageSession> | null | undefined): void;
  leaveProjectCards(projectId: string, id: string | null): unknown;
  projectHasOpenSessions(project: PageProject | null): boolean;
  projectOpenSessions(project: PageProject | null): PageSession[];
  addToSplitCandidates(project: PageProject | null | undefined): PageSession[];
  showAddToSplitMenu(anchor: Element): void;
  canDropSession(id: string | null | undefined, targetId: string | null | undefined): boolean;
  startSessionDrag(event: Event, id: string | null | undefined): void;
  endSessionDrag(): void;
  buildSessionsBar(): void;
  sessionsBarProject(): PageProject | null;
  sessionsTabUnavailable(): boolean;
  placeSessionsBarButtons(inBar: boolean): void;
  stopProjectSessions(project: PageProject | null): Promise<void>;
};

/** What the Sessions tab's stand-ins (projects-view.js) read of the window while they are made. */
export type StandInWindow = OverviewWindow & {
  projectsUi: OverviewWindow['projectsUi'] & { working?: boolean };
  syncSessionsBar?: () => void;
};

export type RunningWork = { sessions: PageSession[]; busy: PageSession[] };

export type StandInTools = { log: string[]; short: (id: string) => string; doc: PageDocument };

export type SessionsTabPageOptions = {
  /** How many sessions the page knows (default 8: S1, S3, S5, S7 are in project p1, S2, S6 in p2). */
  sessions?: number;
  /** Each session's state (default: running). */
  state?: (i: number) => import('../r18a/types').SessionState;
  /** The kind of window (default 'main'). */
  window?: 'main' | 'project' | 'session';
  /** Saved choices. */
  localStorage?: Record<string, string>;
  /** Keep what the page's scripts called while loading in the first snapshot. */
  keepLoad?: boolean;
  /** The page has the Commands, Improve prompt and files buttons in #terminal-header-controls (default true). */
  headerButtons?: boolean;
};

export type Rect = { left: number; top: number; width: number; height: number; right?: number; bottom?: number; x?: number; y?: number };

/** HTMLElement.prototype as the pages patch it: jsdom has no geometry. */
export type RectPrototype = { getBoundingClientRect(this: HTMLElement): Rect };

/** A row of the sidebar's drawer (drawerRows). */
export type RowLookup = (id: string) => PageElement;

/** What loadSessionsTabPage gives: the Overview page with the tab's controls. */
export type SessionsTabPage = OverviewPage<SessionsTabWindow> & {
  config: { running: string[]; busy: string[]; confirm: boolean; remembered: string | null };
  rects: { container: Rect };
  drawerRows(ids: string[], pinned?: string[]): RowLookup;
  layouts(): string | null;
  projects(): PageProject[];
};
