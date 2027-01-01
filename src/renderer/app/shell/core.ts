// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The shell's core: the plan viewer panel, the active session (and what a
// change of it updates), the remembered sidebar tab, the slug groups that stay
// expanded across reloads, the bridge functions the settings panel calls, and
// the open terminals following an app theme change.
//
// Was legacy app.js lines 1-135 (R22a). App state (activeSessionId, openSessions,
// planViewer, the window's mode) comes from state.ts; the other modules' functions
// are imported (R23c).
import { setListState } from '../../views/sidebar/list-view';
import { sessionInFront } from '../../state/claude-accounts';
import { maybe } from '../../../common/maybe';
import type { WindowApi } from '../../../common/ipc/types';
import { ViewerPanel } from '../../views/viewer/viewer-panel';
import { openFileHere } from '../../views/files/files-view';
import { switchPanel } from '../../views/files/file-panel';
import { taskLogViews } from '../../views/task-runner/task-log-view';
import { withReveal } from '../../views/sidebar/reveal';
import { getTerminalTheme, setTerminalTheme, terminalContrast } from '../../terminal/terminal-themes';
import { ACTIVE_SESSION_KEY, LAST_TAB_KEY, app, el, openSessions, projectWindow, sessionWindow } from './state';
import { queryAllInPage } from '../../views/sidebar/page-lookups';
import { commandsMain } from '../../views/commands/CommandPalette';
import { improverMain } from '../../views/prompt-improver/PromptImproverMain';

const isPanel = (opened: unknown): opened is ViewerPanel => typeof opened === 'object' && opened !== null && 'filePath' in opened;

// The plan viewer's panel, made when the shell starts.
let planPanelValue: ViewerPanel | null = null;

/** The old app.js's planPanel: the panel of the plan viewer (null before startCore). */
export function planPanel(): ViewerPanel | null {
  return planPanelValue;
}

/** The main window's session to restore: the one in front, forgotten when none is. */
function rememberSession(id: string | null): void {
  if (id) {
    sessionStorage.setItem(ACTIVE_SESSION_KEY, id);
    localStorage.setItem(ACTIVE_SESSION_KEY, id);
  } else {
    sessionStorage.removeItem(ACTIVE_SESSION_KEY);
    localStorage.removeItem(ACTIVE_SESSION_KEY);
  }
}

// A project window (project-window.js) has no terminals: it starts on none.
// A session window (session-window.js) starts on its own session.
// (activeSessionId's first value: state.ts.)
export function setActiveSession(id: string | null): void {
  app.activeSessionId = id;
  sessionInFront.set(id);
  // The main window's session to restore is the main window's: a session
  // window's file panel and buttons follow its session, nothing is saved.
  if (projectWindow()) return;
  if (!sessionWindow()) {
    // A test's context may have no window, or a preload without this.
    const api: Partial<WindowApi> | undefined = maybe(globalThis.window)?.api;
    api?.setFrontSession?.(id);
    rememberSession(id);
  }
  // Update file panel to show this session's open files/diffs
  switchPanel(id);
  commandsMain()?.updateCommandCatalogButton();
  improverMain()?.updatePromptImproverButton();
}

// Persist slug group expand state across reloads
export function getExpandedSlugs(): Set<string> {
  try {
    return new Set(JSON.parse(sessionStorage.getItem('expandedSlugs') || '[]') as string[]);
  } catch {
    return new Set();
  }
}

export function saveExpandedSlugs(): void {
  const expanded: string[] = [];
  queryAllInPage('.slug-group:not(.collapsed)').forEach((g) => {
    if (g.id) expanded.push(g.id);
  });
  sessionStorage.setItem('expandedSlugs', JSON.stringify(expanded));
}

// Only Sessions and Projects are remembered: the others (Plans, Files,
// Stats) are places you visit, not places you work from.
export function rememberedTab(): string {
  try {
    const saved = localStorage.getItem(LAST_TAB_KEY);
    if (saved === 'terminals') return 'sessions';
    // 'sessions' is what an earlier version saved for its tab of sessions: that list is now all the sessions.
    if (saved === 'sessions') {
      setListState({ view: 'sessions' });
      localStorage.setItem(LAST_TAB_KEY, 'projects');
    }
    return saved === 'agents' ? saved : 'projects';
  } catch {
    return 'projects';
  }
}

/** Every top-level function of this range, for the tests' page globals (testing/page-names/app/shell/install.ts). */
export const globals = { setActiveSession, getExpandedSlugs, saveExpandedSlugs, rememberedTab };

/** What app.js ran at load in lines 1-135, in order. */
export function startCore(): void {
  planPanelValue = new ViewerPanel(el('planViewer'), {
    copyPath: true,
    copyContent: true,
    language: 'markdown',
    storageKey: 'markdownPreviewMode',
    previewByDefault: true,
    onSave: (filePath, content, options) => window.api.savePlan(filePath, content, ...(options ? [options] : [])),
    // This viewer saves plans only: a linked file opens as a click in the Files
    // tab would, in a tab there, whose panel shows the section.
    openLinked: async (filePath, { line, column }) => {
      const opened = await withReveal('openFileHere', openFileHere)(filePath, { line, column });
      return isPanel(opened) ? opened : undefined;
    },
  });

  // currentPlanContent, currentPlanFilePath, currentPlanFilename → views/plans (window accessors, install.ts)

  // The old grid gave way to the Session Overview (session-overview.js); its saved state goes.
  localStorage.removeItem('gridViewActive');

  // (The bridges _setVisibleSessionCount and _setSessionMaxAge went with R23c: init.ts sets state.ts's values.)
  // Another app theme (app-theme.js): the open terminals take its colours.
  window.addEventListener('app-theme-changed', () => {
    const theme = setTerminalTheme(getTerminalTheme());
    for (const entry of [...openSessions.values(), ...taskLogViews.values()]) {
      entry.terminal.options.theme = theme;
      entry.terminal.options.minimumContrastRatio = terminalContrast();
      entry.element.style.backgroundColor = String(theme.background);
    }
  });
}
