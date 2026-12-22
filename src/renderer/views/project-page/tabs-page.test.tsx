// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// tabs-page.ts: what the second half of the project page reads of the page and the functions it calls. Every module it reaches is
// a set of spies that answer with their own name and the arguments they got.
import { beforeEach, describe, expect, test, vi } from 'vitest';

const spies = vi.hoisted(() => {
  const make = (name: string) => vi.fn((...args: unknown[]) => ({ name, args }));
  const table = (...names: string[]): Record<string, ReturnType<typeof make>> => Object.fromEntries(names.map(name => [name, make(name)]));
  const sessions = new Map([['s1', { sessionId: 's1' }]]);
  return { make, table, sessions };
});

vi.mock('../../app/shell/state', () => ({
  app: { cachedProjectTree: { projects: ['tree'] }, cachedProjectTreeAll: { projects: ['all'] }, activeTab: 'projects' },
  sessionMap: () => spies.sessions,
}));
vi.mock('../../app/shell/projects', () => spies.table('loadProjects'));
vi.mock('../../../common/project-icon', () => ({ default: spies.table('pickProjectIconFile', 'makeProjectIcon') }));
vi.mock('../dialogs/session-launch', () => spies.table('resolveDefaultSessionOptions'));
vi.mock('../stopped-session/stopped-session', () => spies.table('selectSession'));
vi.mock('../project-files/files-tab', () => ({ ...spies.table('filesState', 'filesUi'), FILES_LIST_TTL_MS: 4242 }));
vi.mock('../knowledge/links', () => spies.table('knRenderSideCard'));
vi.mock('../project-env/project-lsp-settings', () => spies.table('renderProjectLanguageServers'));
vi.mock('../projects/menus-items', () => spies.table('sessionMoveItems'));
vi.mock('../projects/drawers-render', () => spies.table('refreshProjectCounts'));
vi.mock('../projects/order-drag', () => spies.table('treeCopiesOf'));
vi.mock('../projects/helpers-island', () => ({ projectHelpers: () => spies.table('launchTargetFor', 'cliIcon', 'fileManagerName') }));
vi.mock('../project-flows/island', () => ({
  projectFlows: () => spies.table('toggleProjectDone', 'wakeProject', 'removeProjectFlow', 'toggleTrackDone', 'deleteTrackFlow', 'isProjectSnoozed'),
}));
vi.mock('../../ui/utils', () => spies.table('shortProjectPath'));
vi.mock('../../../../shared/src/plan-parser', () => spies.table('parsePlan', 'parseTodos'));
vi.mock('../../../../shared/src/snooze', () => spies.table('snoozeWakeDescription'));
vi.mock('../../app/shell/open-session', () => spies.table('launchNewSession'));

import { lexical, maybeMore, more } from './tabs-page';
import { forwardEntries } from '../../../../testing/project-page-forwards';

describe('tabs-page: lexical', () => {
  test('reads each value of the shell when it is asked for', () => {
    expect(lexical.cachedProjectTree()).toEqual({ projects: ['tree'] });
    expect(lexical.cachedProjectTreeAll()).toEqual({ projects: ['all'] });
    expect(lexical.filesListTtlMs()).toBe(4242);
    expect(lexical.activeTab()).toBe('projects');
    expect(lexical.sessionMap()).toBe(spies.sessions);
  });
});

describe('tabs-page: more', () => {
  const entries = forwardEntries(more);

  test('has its entries', () => {
    expect(entries.length).toBeGreaterThan(20);
  });

  test.each(entries)('%s goes to the function of its name with the arguments it was given', (name, forward) => {
    expect(forward('first', 2)).toEqual({ name, args: ['first', 2] });
  });
});

describe('tabs-page: maybeMore', () => {
  test.each(forwardEntries(maybeMore))('%s goes to the function of its name with the arguments it declares', (name, forward) => {
    const given = ['first', 2, 'third'].slice(0, forward.length);
    expect(forward(...given)).toEqual({ name, args: given });
  });
});

describe('tabs-page: the project icon module', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  test('is read as a plain module when its default export is empty', async () => {
    vi.doMock('../../../common/project-icon', () => ({ default: undefined, ...spies.table('pickProjectIconFile', 'makeProjectIcon') }));
    const page = await import('./tabs-page');
    const file = new File([], 'file');
    expect(page.more.pickProjectIconFile()).toEqual({ name: 'pickProjectIconFile', args: [] });
    expect(page.more.makeProjectIcon(file)).toEqual({ name: 'makeProjectIcon', args: [file] });
  });
});
