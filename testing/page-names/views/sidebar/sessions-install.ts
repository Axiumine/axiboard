// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page globals of views/sidebar/sessions-install.ts (legacy sidebar.js, session-list.js and search-results.js's
// names), for the tests that drive a page by them (testing/page-names/README.md): renderProjects and renderFlatSessions,
// isSessionRunning, archiveFolderSessions and hideWorktree, the star helpers, the slug and folder ids, and every
// function of the pure modules. `sidebarSearchShown` is a window accessor.
import { archiveFolderSessions, hideWorktree, toggleSessionStar } from '../../../../src/renderer/views/sidebar/sessions/actions';
import { folderId, isSessionRunning, processProjectSessions, sessionStarColor, slugId, starIconSvg } from '../../../../src/renderer/views/sidebar/sessions/model';
import { getSidebarSearchShown, renderFlatSessions, renderProjects, setSidebarSearchShown } from '../../../../src/renderer/views/sidebar/sessions/render';
import * as sessionList from '../../../../src/renderer/views/sidebar/session-list';
import { defineSessionListLazyGlobals } from './session-list';
import * as searchResults from '../../../../src/renderer/views/sidebar/search-results';
import { byName } from '../../../must';
import { pageWindow } from '../../publish';

/** The names of session-list.ts published as page globals (the two lists made from SessionViewModel come separately). */
export const SESSION_LIST_GLOBALS = [
  'SESSION_ORDERS',
  'SESSION_LIST_DEFAULTS',
  'FLAT_SESSIONS_KEY',
  'SESSION_LIST_STORAGE_KEYS',
  'sessionListChoices',
  'validSessionListChoice',
  'loadSessionListPrefs',
  'saveSessionListPrefs',
  'sessionFiltersActive',
  'filterSessionsByPrefs',
  'compareByOrder',
  'sortSessionsByOrder',
  'orderRenderItems',
  'truncateRenderItems',
  'sessionFolderLabel',
  'flatSessionsFolder',
] as const;

/** The names of search-results.ts published as page globals. */
export const SEARCH_RESULTS_GLOBALS = ['sessionTitleMatches', 'searchMatchesWithTitles', 'filterFoldersForSearch', 'projectSearchResults', 'runningAmong', 'uniqueSessions'] as const;

type Page = Record<string, unknown>;

/** The Sessions tab list's globals. */
export function installSidebarSessions(target: Page = pageWindow()): void {
  target.isSessionRunning = isSessionRunning;
  target.slugId = slugId;
  target.folderId = folderId;
  target.renderProjects = renderProjects;
  target.renderFlatSessions = renderFlatSessions;
  target.processProjectSessions = processProjectSessions;
  target.archiveFolderSessions = archiveFolderSessions;
  target.hideWorktree = hideWorktree;
  target.starIconSvg = starIconSvg;
  target.sessionStarColor = sessionStarColor;
  target.toggleSessionStar = toggleSessionStar;

  // Plain values and functions, then the two lists made from SessionViewModel when first read (it loads after the islands bundle).
  for (const name of SESSION_LIST_GLOBALS) target[name] = byName(sessionList)[name];
  defineSessionListLazyGlobals(target);
  for (const name of SEARCH_RESULTS_GLOBALS) target[name] = byName(searchResults)[name];

  // app.js reads `sidebarSearchShown` by name: a window accessor answers the same.
  Object.defineProperty(target, 'sidebarSearchShown', {
    get: getSidebarSearchShown,
    set: setSidebarSearchShown,
    configurable: true,
    enumerable: true,
  });
}
