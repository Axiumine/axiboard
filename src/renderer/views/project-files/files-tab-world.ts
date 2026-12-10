// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A test world for the Files tab: its calls into the rest of the page (filesEnv in files-tab.tsx) pointed at a scope's
// own stand-ins, read when used, as the tab read them when they were page globals. The scope is the vm context
// (testing/project-files-classic.js, which finds a lexical const too) or the page's window (files-tab.drive.ts). A function the scope has not is
// undefined when called, as a `typeof x === 'function'` guard gave.
import { filesEnv } from './files-tab';
import type { FilesEnv } from './files-tab';
import { filesPathsCalls } from '../files-common/paths';

/** A name's value in the scope (a global of the page, lexical or not), undefined when it has none. */
type Scope = (name: string) => unknown;

/** What filesEnv holds as a value (read when used). */
const VALUES = ['projectsUi', 'projectViewer', 'PICONS', 'ICONS', 'cachedProjectTreeAll', 'activePtyIds', 'activeTab', 'LAUNCH_CLIS', 'EditorTabs', 'ViewerPanel'] as const;

/** What filesEnv calls: every other member, but the two windows, which are values of the scope. */
const FUNCTIONS = [
  'selectedProject', 'findTreeProject', 'pathBasename', 'fileKey', 'renderPlanMeta', 'renderOverview', 'showProjectTab', 'selectProject',
  'setProjectGitView', 'launchTargetFor', 'projectSessionsAll', 'sessionTitle', 'cliIcon', 'sessionEventTime', 'openSession', 'launchTerminalSession',
  'resolveDefaultSessionOptions', 'launchNewSession', 'openFileInWindow', 'shellEscape', 'harnessLabel', 'harnessIcon', 'cliIconClass', 'fileIconHtml',
  'flushViewerDrafts', 'knIsAttached', 'knOpenFileSymbols', 'gitGraphState', 'gitGraphSaveUiPrefs', 'gitGraphFocusPending', 'createUnifiedMergeViewer',
  'createReadOnlyViewer', 'applyFilesViewFileAction', 'applyBrowserFileAction', 'canManageBrowserEntry', 'openFilesSearch', 'focusFilesSearch',
  'filesSearchHeadHandlers', 'renderFilesSearch',
] as const;

/** What a function the scope has not answers, when undefined is not what the tab did without it (canManageBrowserEntry: every entry is managed). */
const WITHOUT: Record<string, unknown> = { canManageBrowserEntry: true };

/** Make the tab's calls into the page the scope's. */
export function pointFilesEnvAt(scope: Scope): void {
  const env = filesEnv as unknown as Record<string, unknown>;
  for (const name of VALUES) Object.defineProperty(env, name, { configurable: true, enumerable: true, get: () => scope(name) });
  for (const name of FUNCTIONS) {
    env[name] = (...args: unknown[]): unknown => {
      const fn = scope(name);
      return typeof fn === 'function' ? (fn as (...a: unknown[]) => unknown)(...args) : WITHOUT[name];
    };
  }
  // The roots' labels and basenames (files-common/paths.ts) are the scope's too.
  for (const name of ['folderChipLabel', 'pathBasename'] as const) {
    (filesPathsCalls as Record<string, unknown>)[name] = (...args: unknown[]): unknown => {
      const fn = scope(name);
      return typeof fn === 'function' ? (fn as (...a: unknown[]) => unknown)(...args) : undefined;
    };
  }
  const windows: Pick<FilesEnv, 'projectWindow' | 'sessionWindow'> = {
    projectWindow: () => (scope('PROJECT_WINDOW') as ReturnType<FilesEnv['projectWindow']>) ?? null,
    sessionWindow: () => scope('SESSION_WINDOW') ?? null,
  };
  Object.assign(env, windows);
}
