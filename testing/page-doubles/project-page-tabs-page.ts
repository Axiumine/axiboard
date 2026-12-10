// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Test double (R23e) of src/renderer/views/project-page/tabs-page.ts as it was before R23: the page's
// functions and state looked up on window by their names when used, so the classic test bundles
// (testing/forward-globals.js REPLACED) and their stubs on window keep working; the real module
// imports them now.
// What the second half of the project page shell (Plan and Todos, side cards, Settings, Move
// popover) reads and calls of the rest of the page, each looked up when it is used (never at module
// load: the classic scripts that define them run after the islands bundle) and typed here, in one
// place, in the style of shell-page.ts, whose `call` and `maybe` it extends. Not declared as globals
// on purpose: the names would become properties of `window` for every file of the renderer's types.
type LegacyAnyFn = (...args: never[]) => unknown;
const legacyFn = <F extends LegacyAnyFn = (...args: unknown[]) => unknown>(name: string): F | undefined => {
  const value = (window as unknown as Record<string, unknown>)[name];
  return typeof value === 'function' ? (value as F) : undefined;
};
const legacy = {
  activeTab: (): string | undefined => (window as unknown as { activeTab?: string }).activeTab,
  sessionMap: (): Map<string, unknown> | undefined => (window as unknown as { sessionMap?: Map<string, unknown> }).sessionMap,
};
import { optional, page } from './project-page-shell-page';
import type { LaunchTarget, PFolder, PProject, PSession, PTrack } from '../../src/renderer/views/projects/types';

/** What the Files tab keeps of a project (project-files/files-tab.ts `filesUi`). */
export interface FilesUiLike { root: string | null }
/** What the Files tab keeps of one root of a project (`filesState`): the part the page reads and writes. */
export interface FilesStateLike { selected: string | null; expanded: Set<string>; cache: { clear(): void } }

/** The options a launch takes (resolveDefaultSessionOptions's answer, plus what the item adds). */
export interface LaunchOptions {
  runtime?: string;
  initialPrompt?: string;
  planItem?: { file: string; itemText: string };
  [key: string]: unknown;
}

/** Lexical globals (app.js), read when asked for (a missing one throws like a bare read). */
declare const cachedProjectTree: { projects?: PProject[] } | null | undefined;
declare const cachedProjectTreeAll: { projects?: PProject[] } | null | undefined;
declare const FILES_LIST_TTL_MS: number;

export const lexical = {
  cachedProjectTree: (): { projects?: PProject[] } | null | undefined => cachedProjectTree,
  cachedProjectTreeAll: (): { projects?: PProject[] } | null | undefined => cachedProjectTreeAll,
  /** project-files/files-tab.ts: how long a Recent Files listing is reused. */
  filesListTtlMs: (): number => FILES_LIST_TTL_MS,
  /** app.js: the sidebar tab on screen. */
  activeTab: (): string | undefined => legacy.activeTab(),
  /** app.js: every session by id. */
  sessionMap: (): Map<string, PSession> | undefined => legacy.sessionMap() as Map<string, PSession> | undefined,
};

/** The page's functions this half calls, by their global names. */
export const more = {
  refreshProjectCounts: page<(projectId: string) => void>('refreshProjectCounts'),
  loadProjects: page<() => unknown>('loadProjects'),
  launchTargetFor: page<(project: PProject, track?: PTrack | null) => LaunchTarget>('launchTargetFor'),
  resolveDefaultSessionOptions: page<(target: LaunchTarget) => Promise<LaunchOptions>>('resolveDefaultSessionOptions'),
  launchNewSession: page<(target: LaunchTarget, options: LaunchOptions) => unknown>('launchNewSession'),
  selectSession: page<(session: PSession) => unknown>('selectSession'),
  cliIcon: page<(session: PSession, size?: number) => string>('cliIcon'),
  sessionMoveItems: page<(session: PSession) => Array<Record<string, unknown>>>('sessionMoveItems'),
  toggleProjectDone: page<(project: PProject) => unknown>('toggleProjectDone'),
  wakeProject: page<(project: PProject) => unknown>('wakeProject'),
  removeProjectFlow: page<(project: PProject) => unknown>('removeProjectFlow'),
  toggleTrackDone: page<(project: PProject, track: PTrack, patch: (fields: Record<string, unknown>) => Promise<boolean>) => unknown>('toggleTrackDone'),
  deleteTrackFlow: page<(project: PProject, track: PTrack) => unknown>('deleteTrackFlow'),
  isProjectSnoozed: page<(project: PProject) => boolean>('isProjectSnoozed'),
  snoozeWakeDescription: page<(until: unknown) => string>('snoozeWakeDescription'),
  fileManagerName: page<() => string>('fileManagerName'),
  treeCopiesOf: page<(projectId: string) => Array<Record<string, unknown>>>('treeCopiesOf'),
  pickProjectIconFile: page<() => Promise<File | null | undefined>>('pickProjectIconFile'),
  makeProjectIcon: page<(file: File) => Promise<string>>('makeProjectIcon'),
  parsePlan: page<(text: string | null) => { phases: unknown[]; done: number; next: { title: string } | null }>('parsePlan'),
  parseTodos: page<(text: string | null) => Array<{ line: number; text: string; done: boolean }>>('parseTodos'),
  filesUi: page<(project: PProject) => FilesUiLike>('filesUi'),
  filesState: page<(project: PProject, root: string) => FilesStateLike>('filesState'),
};

/** Functions a window may not have (a `typeof x === 'function'` guard in the legacy code): looked up when read, undefined when absent. */
// The real module calls these three plainly (the islands bundle always has them); a test page that
// does not define one gets what the old `typeof` guard did: nothing drawn, the path as it is.
export const maybeMore = {
  get knRenderSideCard() { return optional<(project: PProject, card: HTMLElement | null) => Promise<unknown>>('knRenderSideCard') ?? ((): Promise<unknown> => Promise.resolve()); },
  get renderProjectLanguageServers() { return optional<(project: PProject, host: HTMLElement | null, detect: HTMLElement | null) => unknown>('renderProjectLanguageServers') ?? ((): unknown => undefined); },
  get shortProjectPath() { return optional<(path: string) => string>('shortProjectPath') ?? ((path: string): string => path); },
};

export type { PFolder, PProject, PSession, PTrack };
