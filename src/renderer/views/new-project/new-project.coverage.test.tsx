// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The New project dialog (NewProjectDialog.tsx, new-project-controller.ts) in the cases its golden does not drive: the
// bare form while the projects root is awaited, a repository found inside a folder with no kind, a search that answers
// nothing, a folder removed while it was read, the answers that fail, and the model the dialog uses when it has no default.
import { act, fireEvent } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  loadProjects: vi.fn(() => Promise.resolve()),
  showProjectOverview: vi.fn(),
  setProjectTab: vi.fn(),
  saveProjectsUi: vi.fn(),
  ui: { selectedProjectId: null as string | null },
}));

vi.mock('../../app/shell/projects', () => ({ loadProjects: mocks.loadProjects }));
vi.mock('../project-page/routing', () => ({ showProjectOverview: mocks.showProjectOverview }));
vi.mock('../projects/helpers-island', () => ({
  projectHelpers: () => ({ setProjectTab: mocks.setProjectTab, saveProjectsUi: mocks.saveProjectsUi }),
  projectsUi: () => mocks.ui,
}));
vi.mock('../../../common/new-project-model', async (importActual) => {
  const actual = await importActual<{ default?: Record<string, unknown> } & Record<string, unknown>>();
  // The module with no `default`, as a page that loaded it as a plain module has it.
  return { ...(actual.default ?? actual), default: undefined };
});

import { NewProjectController, newProjectModel } from './new-project-controller';
import { showNewProjectDialog } from './NewProjectDialog';
import * as Overlay from '../../ui/overlay-target';
import { instance, must } from '../../../../testing/must';

type Api = Record<string, (...args: unknown[]) => unknown>;
const setApi = (api: Api) => {
  Object.assign(window, { api: api });
};
const flush = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
/** The element of a list at `index`, or a failing test that names the place. */
function at<T>(list: ArrayLike<T>, index: number): T {
  const found = Array.from(list).at(index);
  if (found === undefined) throw new Error(`Nothing at ${index} of ${list.length}`);
  return found;
}
const q = (selector: string): HTMLElement => must(document.querySelector<HTMLElement>(selector));
const input = (selector: string): HTMLInputElement => instance(q(selector), HTMLInputElement);

const baseApi = (extra: Api = {}): Api => ({
  getProjectsRoot: () => Promise.resolve('/home/demo/Axiboard'),
  getFolderGitStatus: () => Promise.resolve({ git: false }),
  listEnvFiles: () => Promise.resolve({ files: [], defaults: [] }),
  findFolderRepositories: () => Promise.resolve({ repos: [] }),
  browseFolders: () => Promise.resolve([]),
  createProject: () => Promise.resolve({ project: { id: 'p9' } }),
  ...extra,
});

beforeEach(() => {
  document.body.innerHTML = '<div class="sidebar-tab" data-tab="projects"></div>';
  mocks.ui.selectedProjectId = null;
  setApi(baseApi());
});
afterEach(() => {
  for (const fn of Object.values(mocks)) if (typeof fn === 'function') (fn as ReturnType<typeof vi.fn>).mockClear();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

describe('the model the dialog uses', () => {
  test('is the module itself when it has no default', () => {
    expect(typeof newProjectModel().projectFolders).toBe('function');
    expect(newProjectModel().uniqueNames(['core', 'Core'])).toEqual(['core', 'Core-2']);
  });
});

describe('before the projects root has come', () => {
  test('the form is bare: Add folder, Cancel and Create do nothing, a name typed is kept', async () => {
    let answer!: (root: string) => void;
    setApi(
      baseApi({
        getProjectsRoot: () =>
          new Promise((resolve) => {
            answer = resolve;
          }),
        browseFolders: vi.fn(),
      }),
    );
    const opening = showNewProjectDialog({ name: 'Shop' });
    await flush();
    expect(input('#np-name').value).toBe('Shop');
    fireEvent.click(q('#np-add-folder'));
    fireEvent.click(q('.add-project-cancel-btn'));
    fireEvent.click(q('.add-project-add-btn'));
    fireEvent.change(q('#np-name'), { target: { value: 'Shop 2' } });
    fireEvent.change(q('#np-branch-name'), { target: { value: 'feature' } });
    fireEvent.click(q('#np-shared-branch'));
    await flush();
    expect(window.api.browseFolders).not.toHaveBeenCalled();
    expect(document.querySelector('.np-overlay')).not.toBeNull();
    expect(q('#np-folders').textContent).toBe('');
    expect(q('#np-preview').innerHTML).toBe('');
    expect(window.api.createProject).toBeDefined();
    act(() => {
      answer('/home/demo/Axiboard');
    });
    await opening;
    await flush();
    expect(q('#np-folders').textContent).toContain('None yet');
    expect(input('#np-name').value).toBe('Shop 2');
  });

  test("the fields tell the controller only once it is ready; the flow before it is the form's own state", () => {
    const c = new NewProjectController({ name: 'A' });
    const seen = vi.fn();
    c.subscribe(seen);
    c.setName('B');
    c.setBranch('x');
    c.setShared(false);
    expect([c.name, c.branchValue, c.shared]).toEqual(['B', 'x', false]);
    expect(seen).not.toHaveBeenCalled();
    c.ready = true;
    c.setName('C');
    c.setBranch('y');
    c.setShared(true);
    expect(seen).toHaveBeenCalledTimes(3);
  });
});

describe('the repositories found inside the first folder', () => {
  test('are listed with their kind, or none; a search that answers nothing leaves a note; one that stopped early says so', async () => {
    setApi(
      baseApi({
        getFolderGitStatus: () => Promise.resolve({ git: true, branch: 'main' }),
        findFolderRepositories: () =>
          Promise.resolve({
            repos: [
              { path: '/w/app/a', rel: 'a', kind: 'submodule' },
              { path: '/w/app/b', rel: 'b' },
            ],
            limited: true,
          }),
      }),
    );
    await showNewProjectDialog({ folders: [{ path: '/w/app', mode: 'in-place' }] });
    await flush();
    expect([...document.querySelectorAll('.np-env-file')].map((e) => e.textContent)).toEqual(['asubmodule', 'b']);
    expect(q('.np-folder-note').textContent).toBe('The search stopped early: some repositories may be missing.');
    expect(q('.np-folder-path').textContent).toBe('in place · on main · w/app');
    document.body.innerHTML = '';
    setApi(baseApi({ findFolderRepositories: () => Promise.resolve(null) }));
    await showNewProjectDialog({ folders: [{ path: '/w/app' }] });
    await flush();
    expect(q('.np-folder-note').textContent).toBe('Could not look for repositories inside this folder.');
    document.body.innerHTML = '';
    setApi(baseApi({ findFolderRepositories: () => Promise.reject(new Error('gone')) }));
    await showNewProjectDialog({ folders: [{ path: '/w/app' }] });
    await flush();
    expect(q('.np-folder-note').textContent).toBe('Could not look for repositories inside this folder.');
  });
});

describe('the lists of repositories and environment files', () => {
  test('Select none and Select all change every box, a box ticked adds one; the count follows, and the environment files copy by ticks', async () => {
    setApi(
      baseApi({
        getFolderGitStatus: () => Promise.resolve({ git: true, branch: 'main' }),
        listEnvFiles: () => Promise.resolve({ files: ['.env', '.env.local'], defaults: ['.env'] }),
        findFolderRepositories: () =>
          Promise.resolve({
            repos: [
              { path: '/w/app/a', rel: 'a', kind: 'clone' },
              { path: '/w/app/b', rel: 'b', kind: 'checkout' },
            ],
          }),
      }),
    );
    await showNewProjectDialog({ folders: [{ path: '/w/app', mode: 'worktree' }] });
    await flush();
    const list = (i: number): HTMLElement => at(document.querySelectorAll<HTMLElement>('.np-folder-env'), i);
    const count = (i: number) => list(i).querySelector('.np-env-count')?.textContent;
    const link = (i: number, n: number): HTMLElement => at(list(i).querySelectorAll<HTMLElement>('.np-link'), n);
    const box = (i: number, n: number): HTMLElement => at(list(i).querySelectorAll<HTMLElement>('input[type="checkbox"]'), n);
    expect(count(0)).toBe('2 of 2 selected');
    expect(count(1)).toBe('1 of 2 selected');
    fireEvent.click(link(0, 1));
    await flush();
    expect(count(0)).toBe('0 of 2 selected');
    fireEvent.click(box(0, 0));
    await flush();
    expect(count(0)).toBe('1 of 2 selected');
    fireEvent.click(link(0, 0));
    await flush();
    expect(count(0)).toBe('2 of 2 selected');
    fireEvent.click(box(1, 1));
    await flush();
    expect(count(1)).toBe('2 of 2 selected');
    expect(q('#np-preview').textContent).toContain('.env, .env.local');
    fireEvent.click(box(0, 0));
    await flush();
    expect(count(0)).toBe('1 of 2 selected');
  });
});

describe('the answers that fail or arrive late', () => {
  test('a folder removed while it was read is not painted; a read that throws leaves the row waiting', async () => {
    let answer!: (git: unknown) => void;
    setApi(
      baseApi({
        getFolderGitStatus: () =>
          new Promise((resolve) => {
            answer = resolve;
          }),
      }),
    );
    const c = new NewProjectController({ folders: [{ path: '/w/one' }] });
    await c.open();
    const gen = c.gen;
    const folder = at(c.folders, 0);
    const reading = c.readFolder(folder);
    c.removeFolder(folder);
    const afterRemove = c.gen;
    answer({ git: true, branch: 'dev' });
    await reading;
    expect(c.gen).toBe(afterRemove);
    expect(afterRemove).toBeGreaterThan(gen);
    const throwing = new NewProjectController({ folders: [{ path: '/w/two' }] });
    setApi(
      baseApi({
        getFolderGitStatus: () => {
          throw new Error('no bridge');
        },
      }),
    );
    await throwing.open();
    await flush();
    expect(throwing.folders[0]?.git).toBeNull();
    expect(throwing.createDisabled).toBe(false);
  });

  test('a folder whose git or env answer fails is read as a plain folder; no answer is a plain folder too', async () => {
    setApi(baseApi({ getFolderGitStatus: () => Promise.reject(new Error('x')), listEnvFiles: () => Promise.reject(new Error('y')) }));
    const c = new NewProjectController({ folders: [{ path: '/w/one' }] });
    await c.open();
    await flush();
    expect(c.folders[0]).toMatchObject({ git: { git: false }, mode: 'in-place', envFiles: [] });
    setApi(baseApi({ getFolderGitStatus: () => Promise.resolve(null), listEnvFiles: () => Promise.resolve(null) }));
    const nothing = new NewProjectController({ folders: [{ path: '/w/two', mode: 'worktree' }] });
    await nothing.open();
    await flush();
    expect(nothing.folders[0]).toMatchObject({ git: { git: false }, mode: 'worktree' });
  });

  test('the projects root that does not come keeps the default; a folder asked for twice or none is not added', async () => {
    setApi(baseApi({ getProjectsRoot: () => Promise.reject(new Error('no root')) }));
    const c = new NewProjectController();
    await c.open();
    expect(c.root).toBe('~/Axiboard');
    await c.addFolder('/w/one');
    await c.addFolder('/w/one');
    await c.addFolder(null);
    await c.addFolder('');
    expect(c.folders).toHaveLength(1);
    setApi(baseApi({ getProjectsRoot: () => Promise.resolve('') }));
    const empty = new NewProjectController();
    await empty.open();
    expect(empty.root).toBe('~/Axiboard');
  });
});

describe('Create', () => {
  test('an answer with nothing, and an exception, are shown in the dialog; the button is free again', async () => {
    const c = new NewProjectController({ name: 'Shop' });
    await c.open();
    setApi(baseApi({ createProject: () => Promise.resolve(null) }));
    await c.create();
    expect(c.error).toBe('Could not create the project.');
    expect(c.createDisabled).toBe(false);
    expect(c.createLabel).toBe('Create project');
    setApi(baseApi({ createProject: () => Promise.reject(new Error('disk full')) }));
    await c.create();
    expect(c.error).toBe('disk full');
    expect(c.errorDisplay).toBe('block');
  });

  test('a failure that says nothing is still a failure: a throw with no message, an empty or missing error', async () => {
    const c = new NewProjectController({ name: 'Shop' });
    c.onClose = vi.fn();
    await c.open();
    const silent: Api['createProject'][] = [() => Promise.reject(new Error('')), () => Promise.resolve({ error: '' }), () => Promise.resolve({ error: undefined })];
    for (const createProject of silent) {
      setApi(baseApi({ createProject }));
      c.showError('');
      await c.create();
      expect(c.error).toBe('Could not create the project.');
      expect(c.createDisabled).toBe(false);
    }
    expect(c.closed).toBe(false);
    expect(mocks.loadProjects).not.toHaveBeenCalled();
    expect(mocks.setProjectTab).not.toHaveBeenCalled();
  });

  test('no name asks for one; while folders are searched nothing is sent; a worktree names its own branch unless shared', async () => {
    const create = vi.fn(() => Promise.resolve({ project: { id: 'p1' } }));
    setApi(baseApi({ createProject: create, getFolderGitStatus: () => Promise.resolve({ git: true, branch: 'main' }), listEnvFiles: () => Promise.resolve({ files: ['.env'], defaults: ['.env'] }) }));
    const c = new NewProjectController({ folders: [{ path: '/w/app', mode: 'worktree' }] });
    await c.open();
    await flush();
    await c.create();
    expect(c.error).toBe('Give the project a name.');
    expect(c.focusRequest).toBe('name');
    c.setName('Shop');
    at(c.folders, 0).scanning = true;
    await c.create();
    expect(create).not.toHaveBeenCalled();
    at(c.folders, 0).scanning = false;
    c.setShared(false);
    c.setRowBranch(at(c.folders, 0), ' mine ');
    await c.create();
    expect(create).toHaveBeenLastCalledWith({ name: 'Shop', folders: [{ path: '/w/app', mode: 'worktree', branch: 'mine', copyEnv: ['.env'] }], sharedBranch: false, branchName: '' });
    expect(c.createLabel).toBe('Create project');
  });

  test('the new project is selected on its Overview; the Projects tab is clicked when it is not the one shown, else the Overview shows; folders that could not be made are told', async () => {
    const alert = vi.spyOn(Overlay, 'alertOnTarget').mockImplementation(() => undefined);
    const tab = q('.sidebar-tab');
    const clicked = vi.fn();
    tab.addEventListener('click', clicked);
    setApi(baseApi({ createProject: () => Promise.resolve({ project: { id: 'p9' }, errors: ['a: no branch', 'b: exists'], warnings: ['c: its hook failed'] }) }));
    const c = new NewProjectController({ name: 'Shop' });
    c.onClose = vi.fn();
    await c.open();
    await c.create();
    expect(mocks.ui.selectedProjectId).toBe('p9');
    expect(mocks.setProjectTab).toHaveBeenCalledWith('p9', 'overview');
    expect(mocks.saveProjectsUi).toHaveBeenCalledTimes(1);
    expect(mocks.loadProjects).toHaveBeenCalledTimes(1);
    expect(c.onClose).toHaveBeenCalledTimes(1);
    expect(c.closed).toBe(true);
    expect(clicked).toHaveBeenCalledTimes(1);
    expect(alert).toHaveBeenCalledWith(expect.stringContaining('a: no branch\nb: exists'));
    expect(alert).toHaveBeenLastCalledWith('Project created.\n\nc: its hook failed');
    const { app } = await import('../../app/shell/state');
    app.activeTab = 'projects';
    setApi(baseApi({ createProject: () => Promise.resolve({}) }));
    await c.create();
    expect(clicked).toHaveBeenCalledTimes(1);
    expect(mocks.showProjectOverview).toHaveBeenCalledTimes(1);
    expect(mocks.ui.selectedProjectId).toBeNull();
    tab.remove();
    app.activeTab = 'sessions';
    await c.create();
    expect(mocks.showProjectOverview).toHaveBeenCalledTimes(2);
    expect(alert).toHaveBeenCalledTimes(2);
  });
});

describe('the keys', () => {
  test('Escape closes the dialog, Enter in the name creates, Enter elsewhere does not; another key does nothing', async () => {
    const create = vi.fn(() => Promise.resolve({ project: { id: 'p1' } }));
    setApi(baseApi({ createProject: create }));
    await showNewProjectDialog({ name: 'Shop' });
    await flush();
    const key = (init: KeyboardEventInit) => {
      document.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, ...init }));
    };
    q('#np-add-folder').focus();
    key({ key: 'Enter' });
    expect(create).not.toHaveBeenCalled();
    key({ key: 'a' });
    q('#np-name').focus();
    key({ key: 'Enter' });
    await flush();
    expect(create).toHaveBeenCalledTimes(1);
    document.body.innerHTML = '';
    await showNewProjectDialog({ name: 'Other' });
    await flush();
    key({ key: 'Escape' });
    await flush();
    expect(document.querySelector('.np-overlay')).toBeNull();
  });
});
