// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page's ListEnv (list-page-env.ts): every function it hands the sidebar's project list is the one of the
// module that defines it, called when it is used, and every value is read from where the page keeps it. The
// modules it reaches are stand-ins that answer with their own name and the arguments they were given.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const stand = vi.hoisted(() => {
  /** A function that answers with its name and what it was given. */
  const fn = (name: string) => vi.fn((...args: unknown[]) => ({ name, args }));
  /** The functions of a module by name, one stand-in each. */
  const module = (...names: string[]): Record<string, unknown> => Object.fromEntries(names.map((name) => [name, fn(name)]));
  /** An object that has every function: the helpers and the flows the page installs. */
  const anything = (prefix: string): Record<string, unknown> => {
    const made = new Map<string, unknown>();
    return new Proxy(
      {},
      {
        get: (_target, name) => {
          if (typeof name !== 'string') return undefined;
          if (!made.has(name)) made.set(name, fn(`${prefix}.${name}`));
          return made.get(name);
        },
      },
    );
  };
  return { fn, module, anything, helpers: anything('helper'), flows: anything('flow'), ui: { grouped: true }, labels: { overview: 'Overview' }, views: { SessionRow: 'row', ArchivedSection: 'section' } };
});

vi.mock('../../app/shell/activity', () => stand.module('clearUnread', 'markUnread', 'sessionEventTime'));
vi.mock('../../app/shell/core', () => stand.module('setActiveSession'));
vi.mock('../../app/shell/projects', () => stand.module('loadProjects'));
vi.mock('../../app/shell/running', () => stand.module('confirmAndStopSession', 'dismissSession', 'isDismissibleSession'));
vi.mock('../../app/shell/sidebar-controls', () => stand.module('leaveOutOfSearch', 'refreshSidebar'));
vi.mock('../../app/shell/open-session', () => stand.module('launchNewSession', 'openSession'));
vi.mock('../../terminal/terminal-manager', () => stand.module('persistTerminalSession'));
vi.mock('../../ui/context-menu', () => stand.module('showContextMenu'));
vi.mock('../../ui/prompt-dialog', () => stand.module('showPromptDialog'));
vi.mock('../dialogs/dialogs', () => stand.module('showContinueDialog', 'showNewSessionDialog', 'showResumeSessionDialog'));
vi.mock('../dialogs/new-session-popover', () => stand.module('showNewSessionPopover'));
vi.mock('../dialogs/session-launch', () => stand.module('forkSession', 'launchTerminalSession', 'resolveDefaultSessionOptions'));
vi.mock('../files/note-panel', () => stand.module('openProjectNote'));
vi.mock('../new-project/NewProjectDialog', () => stand.module('showNewProjectDialog'));
vi.mock('../project-flows/island', () => ({ projectFlows: () => stand.flows }));
vi.mock('../project-page/project-files', () => stand.module('archivedCounts', 'fileContent', 'loadProjectFiles'));
vi.mock('../project-page/project-window', () => ({ ...stand.module('openProjectTabWindow'), PROJECT_WINDOW_TAB_LABELS: stand.labels }));
vi.mock('../project-page/reveal', () => stand.module('showTrackInDrawer'));
vi.mock('../project-page/routing', () => stand.module('showRememberedProjectView'));
vi.mock('../project-page/settings', () => stand.module('chooseProjectIcon'));
vi.mock('../project-page/TrackCard', () => stand.module('sessionsOfTrack'));
vi.mock('../schedules/ScheduleDialog', () => stand.module('showScheduleDialog'));
vi.mock('../schedules/squad-dialog', () => stand.module('showSquadDialog'));
vi.mock('../sidebar/reveal', () => ({ withReveal: (_name: string, fn: unknown) => fn }));
vi.mock('../sidebar/search-results', () => stand.module('projectSearchResults'));
vi.mock('../sidebar/sessions/actions', () => stand.module('toggleSessionStar'));
vi.mock('../sidebar/sessions/model', () => stand.module('isSessionRunning', 'starIconSvg'));
vi.mock('../split/session-split', () => stand.module('splitLayouts', 'splitMenuItems'));
vi.mock('../transcript/viewer', () => stand.module('showJsonlViewer'));
vi.mock('../stopped-session/stopped-session', () => stand.module('selectSession'));
vi.mock('./env', () => ({ noteScreenOfThisWindow: () => 'note-screen' }));
vi.mock('./helpers', () => stand.module('isPathInside', 'pathBasename'));
vi.mock('./helpers-island', () => ({ projectHelpers: () => stand.helpers, projectsUi: () => stand.ui }));
vi.mock('./list-env', () => ({ sessionRowViews: () => stand.views }));

import { app, responseReadySessions, searchExcluded, sessionMap } from '../../app/shell/state';
import { pageListEnv } from './list-page-env';
import { partly, unchecked } from '../../../../testing/stand-in';
import type { PProject } from './types';
import { fieldsOf } from '../../../common/unknown-values';

const SENTINEL = { sentinel: true };
const own = Object.getOwnPropertyDescriptors(pageListEnv);
const getters = Object.entries(own)
  .filter(([, descriptor]) => descriptor.get)
  .map(([name]) => name);
const read = (name: string): unknown => fieldsOf(pageListEnv)[name];
const functions = Object.entries(own)
  .filter(([name, descriptor]) => descriptor.get === undefined && typeof read(name) === 'function')
  .map(([name]) => name);
/** The page's element with this id, put in the document. */
function put(id: string): HTMLElement {
  const element = document.createElement('div');
  element.id = id;
  document.body.append(element);
  return element;
}

beforeEach(() => {
  document.body.replaceChildren();
});
afterEach(() => {
  delete unchecked<{ AppTheme?: unknown }>(window).AppTheme;
});

describe('the functions of the page', () => {
  test('there are functions and values to check', () => {
    expect([functions.length > 70, getters.length > 20]).toEqual([true, true]);
  });

  test.each(functions)('%s is the function of the module that defines it, called with what it was given', (name) => {
    const answer = unchecked<(...args: unknown[]) => unknown>(read(name))(SENTINEL, 2);
    expect(answer).toEqual({ name: unchecked<string>(expect.any(String)), args: [SENTINEL, 2] });
    expect(unchecked<{ name: string }>(answer).name.split('.').pop()).toBe(name);
  });

  test('archivedCounts asks the plan archive of the project files', () => {
    expect(pageListEnv.archivedCounts(partly<PProject>({ id: 'p1' }))).toEqual({ name: 'archivedCounts', args: [{ id: 'p1' }] });
  });
});

describe('the values of the page', () => {
  test.each(getters)('%s can be read', (name) => {
    expect(() => read(name)).not.toThrow();
  });

  test("the elements are the page's, and the search input and the terminal header may be missing", () => {
    expect([pageListEnv.projectsContent, pageListEnv.projectViewer, pageListEnv.terminalHeader, pageListEnv.searchInput]).toEqual([null, null, undefined, null]);
    const [content, viewer, header, input] = ['projects-content', 'project-viewer', 'terminal-header', 'search-input'].map(put);
    expect(pageListEnv.projectsContent).toBe(content);
    expect(pageListEnv.projectViewer).toBe(viewer);
    expect(pageListEnv.terminalHeader).toBe(header);
    expect(pageListEnv.searchInput).toBe(input);
  });

  test("the state is the app shell's", () => {
    const tree = { projects: [] };
    const matches = new Set(['S1']);
    Object.assign(app, { searchMatchIds: matches, cachedProjectTree: tree, cachedProjectTreeAll: tree, cachedProjects: [], cachedAllProjects: [], showArchived: true, visibleSessionCount: 12, sessionMaxAgeDays: 9, activeSessionId: 'S1' });
    expect(pageListEnv.searchMatchIds).toBe(matches);
    expect([pageListEnv.cachedProjectTree, pageListEnv.cachedProjectTreeAll]).toEqual([tree, tree]);
    expect([pageListEnv.cachedProjects, pageListEnv.cachedAllProjects]).toEqual([[], []]);
    expect([pageListEnv.showArchived, pageListEnv.visibleSessionCount, pageListEnv.sessionMaxAgeDays, pageListEnv.activeSessionId]).toEqual([true, 12, 9, 'S1']);
    expect(pageListEnv.searchExcluded).toBe(searchExcluded);
    expect(pageListEnv.sessionMap).toBe(sessionMap());
    expect(pageListEnv.responseReadySessions).toBe(responseReadySessions);
  });

  test("the page's own objects come from their modules, and the theme only when the page has one", () => {
    expect([pageListEnv.projectsUi, pageListEnv.PROJECT_WINDOW_TAB_LABELS]).toEqual([stand.ui, stand.labels]);
    expect([pageListEnv.SessionRow, pageListEnv.ArchivedSection]).toEqual(['row', 'section']);
    expect([pageListEnv.noteScreen, pageListEnv.launchMenuItems, pageListEnv.splitMenuItems]).toEqual(['note-screen', stand.helpers.launchMenuItems, unchecked<unknown>(expect.any(Function))]);
    expect(pageListEnv.AppTheme).toBeUndefined();
    const theme = { paint: vi.fn() };
    unchecked<{ AppTheme: unknown }>(window).AppTheme = theme;
    expect(pageListEnv.AppTheme).toBe(theme);
  });
});
