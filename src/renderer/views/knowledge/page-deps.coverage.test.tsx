// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Node Knowledge tab calls outside its own folder (page-deps.ts): each entry hands its arguments to the module
// that does the work, and gives back what that module gives. The modules are stubs.
import { describe, expect, test, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  launchNewSession: vi.fn(() => 'launched'),
  openFormDialog: vi.fn(() => ({ dialog: 'form' })),
  resolveDefaultSessionOptions: vi.fn(() => Promise.resolve({ model: 'm' })),
  filesUi: vi.fn(() => ({ root: '/r' })),
  filesState: vi.fn(() => ({ selected: 'a.ts' })),
  openFileInProjectEditor: vi.fn(() => 'opened'),
  openFilesSearch: vi.fn(),
  showProjectTab: vi.fn(() => 'shown'),
  flashSaved: vi.fn(() => 'flashed'),
  projectViewerEl: vi.fn(() => 'viewer'),
  attachFolderAsk: vi.fn(() => 'asked'),
  helpers: {
    selectedProject: vi.fn(() => ({ id: 'sel' })),
    findTreeProject: vi.fn(() => ({ id: 'found' })),
    projectTab: vi.fn(() => 'files'),
    launchTargetFor: vi.fn(() => 'target'),
  },
}));

vi.mock('../../app/shell/open-session', () => ({ launchNewSession: mocks.launchNewSession }));
vi.mock('../../ui/form-dialog', () => ({ openFormDialog: mocks.openFormDialog }));
vi.mock('../dialogs/session-launch', () => ({ resolveDefaultSessionOptions: mocks.resolveDefaultSessionOptions }));
vi.mock('../project-files/files-tab', () => ({
  projectEditors: new Map([['p', 'editor']]),
  filesState: mocks.filesState,
  filesUi: mocks.filesUi,
  openFileInProjectEditor: mocks.openFileInProjectEditor,
}));
vi.mock('../project-files/files-tab-env', () => ({ filesEnv: { openFilesSearch: mocks.openFilesSearch } }));
vi.mock('../project-page/routing', () => ({ showProjectTab: mocks.showProjectTab }));
vi.mock('../project-page/settings', () => ({ flashSaved: mocks.flashSaved }));
vi.mock('../project-page/shell-state', () => ({ projectViewerEl: mocks.projectViewerEl }));
vi.mock('../projects/helpers-island', () => ({ projectHelpers: () => mocks.helpers }));
vi.mock('../projects/menus-items', () => ({ attachFolderAsk: mocks.attachFolderAsk }));

import { pageDeps } from './page-deps';

const project = { id: 'p1' };
const target = { projectPath: '/demo/alpha', projectId: 'p1', trackId: null, projectName: 'Alpha' };
const track = { id: 't1', name: 'Alpha track', sessions: [] };

describe('the entries of pageDeps', () => {
  test('the page values are read when asked', () => {
    expect(pageDeps.projectViewer()).toBe('viewer');
    expect(pageDeps.projectEditors().get('p')).toBe('editor');
  });

  test("the project page's selection and tabs", () => {
    expect(pageDeps.selectedProject()).toEqual({ id: 'sel' });
    expect(pageDeps.findTreeProject('x')).toEqual({ id: 'found' });
    expect(mocks.helpers.findTreeProject).toHaveBeenCalledWith('x');
    expect(pageDeps.projectTab(project)).toBe('files');
    expect(pageDeps.showProjectTab(project, 'knowledge')).toBe('shown');
    expect(mocks.showProjectTab).toHaveBeenCalledWith(project, 'knowledge');
    expect(pageDeps.launchTargetFor(project, track)).toBe('target');
    expect(mocks.helpers.launchTargetFor).toHaveBeenCalledWith(project, track);
  });

  test('the launch helpers and the dialogs', async () => {
    expect(pageDeps.launchNewSession(target, { runtime: 'claude' })).toBe('launched');
    expect(mocks.launchNewSession).toHaveBeenCalledWith(target, { runtime: 'claude' });
    await expect(pageDeps.resolveDefaultSessionOptions(target)).resolves.toEqual({ model: 'm' });
    expect(pageDeps.attachFolderAsk(project)).toBe('asked');
    const options = { title: 't', bodyHtml: '', onSubmit: () => Promise.resolve() };
    expect(pageDeps.gitGraphOpenDialog(options)).toEqual({ dialog: 'form' });
    expect(mocks.openFormDialog).toHaveBeenCalledWith(options);
    expect(pageDeps.flashSaved(null)).toBe('flashed');
  });

  test("the Files tab's state and editor", () => {
    expect(pageDeps.filesUi(project)).toEqual({ root: '/r' });
    expect(pageDeps.filesState(project, '/r')).toEqual({ selected: 'a.ts' });
    expect(mocks.filesState).toHaveBeenCalledWith(project, '/r');
    expect(pageDeps.openFileInProjectEditor(project, 'a.ts', { root: '/r' })).toBe('opened');
    expect(mocks.openFileInProjectEditor).toHaveBeenCalledWith(project, 'a.ts', { root: '/r' });
    pageDeps.openFilesSearch(project, { root: '/r', include: '', find: { query: 'q' } });
    expect(mocks.openFilesSearch).toHaveBeenCalledWith(project, { root: '/r', include: '', find: { query: 'q' } });
  });
});
