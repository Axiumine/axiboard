// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The project flows over plain stand-ins (no golden): the corners the goldens leave: a session with no title to fall back on,
// a project with no folder list, the page without its task list, singular and plural in the stop and done messages, the
// snooze presets, and the focus repaint with nothing snoozed.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { Mock } from 'vitest';

const h = vi.hoisted(() => ({ alerts: [] as unknown[], dropped: [] as string[] }));

vi.mock('../../ui/overlay-target', () => ({
  alertOnTarget: (message: unknown) => {
    h.alerts.push(message);
  },
  confirmOnTarget: () => true,
}));

vi.mock('../overview/edit/open-edits', () => ({
  dropEdit: (projectId: string) => {
    h.dropped.push(projectId);
  },
}));

import { must } from '../../../../testing/dom-query';
import { partly } from '../../../../testing/stand-in';
import { createProjectFlows } from './flows';
import type { FlowDialogs } from './flows-dialogs';
import type { FlowProject, FlowSession, FlowsEnv } from './flows-env';
import { wireProjectPage } from '../../app/wire/project-page';
import { wireProjects } from '../../app/wire/projects';
import { wireShell } from '../../app/wire/shell';

wireProjectPage();
wireProjects();
wireShell();

type Spy = ReturnType<typeof vi.fn>;
interface Api {
  renameSession: Spy;
  updateProject: Spy;
  detachProjectFolder: Spy;
  getProjectGitStatus: Spy;
}
let api: Api;
/** The members of the environment a test sets or reads as mocks; the others are plain stand-ins. */
type Mocked = 'loadProjects' | 'showPromptDialog' | 'projectSessionsAll' | 'currentProjectTree' | 'renderProjectList';
type TestEnv = { -readonly [K in keyof FlowsEnv]?: FlowsEnv[K] } & { [K in Mocked]: Mock<FlowsEnv[K]> };
let env: TestEnv;
let dialogs: { [K in keyof FlowDialogs]: Mock<FlowDialogs[K]> };

const project = (more: Partial<FlowProject> = {}): FlowProject => ({ id: 'p1', name: 'Alpha', root: '/demo/alpha', ...more });
const session = (id: string, more: Partial<FlowSession> = {}): FlowSession => ({ sessionId: id, ...more });
const flowsOf = (): ReturnType<typeof createProjectFlows> => createProjectFlows(partly<FlowsEnv>(env), dialogs);

beforeEach(() => {
  Object.assign(h, { alerts: [], dropped: [] });
  api = {
    renameSession: vi.fn().mockResolvedValue({}),
    updateProject: vi.fn().mockResolvedValue({}),
    detachProjectFolder: vi.fn().mockResolvedValue({}),
    getProjectGitStatus: vi.fn().mockResolvedValue({ byPath: {} }),
  };
  Object.assign(window, { api: api });
  env = {
    loadProjects: vi.fn<FlowsEnv['loadProjects']>(),
    showPromptDialog: vi.fn<FlowsEnv['showPromptDialog']>(),
    projectSessionsAll: vi.fn<FlowsEnv['projectSessionsAll']>(() => []),
    isSessionRunning: vi.fn(() => true),
    sessionTitle: (s: FlowSession) => `title ${s.sessionId}`,
    schedulesForProject: vi.fn(() => []),
    pathBasename: (path: string) => path.split('/').pop() ?? '',
    shortPathLabel: (path: string) => path,
    groupState: vi.fn(() => 'idle'),
    currentProjectTree: vi.fn<FlowsEnv['currentProjectTree']>(() => null),
    projectsUi: partly<FlowsEnv['projectsUi']>({ selectedProjectId: 'other' }),
    renderProjectList: vi.fn<FlowsEnv['renderProjectList']>(),
  };
  dialogs = {
    detachFolder: vi.fn<FlowDialogs['detachFolder']>(),
    deleteTrack: vi.fn<FlowDialogs['deleteTrack']>(),
    stopWork: vi.fn<FlowDialogs['stopWork']>().mockResolvedValue(true),
    markDone: vi.fn<FlowDialogs['markDone']>().mockResolvedValue({ deleteWorktrees: false }),
  };
});
afterEach(() => {
  Reflect.deleteProperty(window, 'api');
});

describe('renaming a session', () => {
  test('with no AI title and no summary the field starts empty, and any name is a new one', async () => {
    env.showPromptDialog.mockResolvedValue('My name');
    const target = session('s1');
    await flowsOf().renameSessionFlow(target);
    expect(env.showPromptDialog).toHaveBeenCalledWith(expect.objectContaining({ value: '' }));
    expect(api.renameSession).toHaveBeenCalledWith('s1', 'My name');
    expect(target.name).toBe('My name');
    expect(env.loadProjects).toHaveBeenCalledTimes(1);
  });

  test('the summary is the fallback; typing it back clears the stored name', async () => {
    env.showPromptDialog.mockResolvedValue('Fix the login');
    const target = session('s1', { name: 'Old', summary: 'Fix the login' });
    await flowsOf().renameSessionFlow(target);
    expect(api.renameSession).toHaveBeenCalledWith('s1', null);
    expect(target.name).toBeNull();
  });
});

describe('the work still running in a project', () => {
  test('a page with no task list and no busy state has sessions only, none busy', () => {
    env.projectSessionsAll.mockReturnValue([session('s1')]);
    expect(flowsOf().runningWorkInProject(project())).toEqual({ sessions: [session('s1')], tasks: [], busy: [] });
  });

  test('a task list with no tasks, and tasks that are not running, count for nothing; a busy session is marked', () => {
    env.projectSessionsAll.mockReturnValue([session('s1'), session('s2')]);
    env.sessionBusyState = new Map([
      ['s2', true],
      ['s1', false],
    ]);
    env.taskPseudoProject = vi.fn(() => ({ tasks: [{ label: 'build', run: { running: true } }, { label: 'idle', run: null }, { label: 'later' }] }));
    const running = flowsOf().runningWorkInProject(project());
    expect(running.tasks.map((task) => task.label)).toEqual(['build']);
    expect(running.busy.map((s) => s.sessionId)).toEqual(['s2']);
    env.taskPseudoProject = vi.fn(() => null);
    expect(flowsOf().runningWorkInProject(project()).tasks).toEqual([]);
    env.taskPseudoProject = vi.fn(() => ({}));
    expect(flowsOf().runningWorkInProject(project()).tasks).toEqual([]);
  });

  test('the stop question counts sessions and tasks, in the singular and in the plural', async () => {
    const flows = flowsOf();
    await flows.confirmStopWork(project(), { sessions: [session('a')], tasks: [{ label: 't' }] });
    expect(dialogs.stopWork).toHaveBeenLastCalledWith(expect.objectContaining({ title: 'Stop 1 running session and 1 running task in Alpha?' }));
    await flows.confirmStopWork(project(), { sessions: [session('a'), session('b')], tasks: [{ label: 't' }, { label: 'u' }] }, { where: 'matching "api"' });
    expect(dialogs.stopWork).toHaveBeenLastCalledWith(expect.objectContaining({ title: 'Stop 2 running sessions and 2 running tasks matching "api"?' }));
    await flows.confirmStopWork(null, { sessions: [], tasks: [{ label: 't' }] }, { where: 'here' });
    expect(dialogs.stopWork).toHaveBeenLastCalledWith(expect.objectContaining({ title: 'Stop 1 running task here?' }));
  });
});

describe('marking a project done', () => {
  test('a project with no folder list has no worktrees, and nothing to ask when nothing is running', async () => {
    const flows = flowsOf();
    expect(await flows.projectWorktreesWithState(project())).toEqual([]);
    await flows.toggleProjectDone(project());
    expect(dialogs.markDone).not.toHaveBeenCalled();
    expect(api.updateProject).toHaveBeenCalledWith('p1', { status: 'done' });
  });

  test('a worktree that stays on disk is said once, and a few of them are counted', async () => {
    const folders = [
      { path: '/demo/wt1', mode: 'worktree', branch: 'one' },
      { path: '/demo/wt2', mode: 'worktree' },
    ];
    api.getProjectGitStatus.mockResolvedValue({ byPath: { '/demo/wt1': { git: true, dirty: true } } });
    api.detachProjectFolder.mockResolvedValue({ error: 'busy', dirty: true });
    dialogs.markDone.mockResolvedValue({ deleteWorktrees: true });
    await flowsOf().toggleProjectDone(project({ folders: folders.slice(0, 1) }));
    expect(h.alerts).toHaveLength(1);
    expect(h.alerts[0]).toBe('Alpha is done, but one worktree was not deleted and stays on disk:\n\n/demo/wt1\n  It has uncommitted changes.');
    h.alerts = [];
    api.getProjectGitStatus.mockResolvedValue({});
    api.detachProjectFolder.mockResolvedValue({ error: 'busy' });
    await flowsOf().toggleProjectDone(project({ folders }));
    expect(h.alerts[0]).toBe('Alpha is done, but 2 worktrees were not deleted and stay on disk:\n\n/demo/wt1\n  busy\n\n/demo/wt2\n  busy');
  });
});

describe('deleting the worktrees of a finished project', () => {
  test('worktrees that are deleted leave nothing to say', async () => {
    dialogs.markDone.mockResolvedValue({ deleteWorktrees: true });
    await flowsOf().toggleProjectDone(project({ folders: [{ path: '/demo/wt1', mode: 'worktree' }] }));
    expect(api.detachProjectFolder).toHaveBeenCalledWith('p1', '/demo/wt1', { removeWorktree: true, force: false });
    expect(h.alerts).toEqual([]);
    expect(env.loadProjects).toHaveBeenCalledTimes(1);
  });
});

describe('removing a project', () => {
  /** Removes p1 with the word typed; `answer` is what main says. */
  async function remove(answer: object | null, selected: string): Promise<{ places: string[]; placeholder: HTMLElement; asked: Mock }> {
    const navigationByProject = new Map([
      ['p1', {}],
      ['p2', {}],
    ]);
    const placeholder = document.createElement('div');
    placeholder.style.display = 'none';
    const deleteProject = vi.fn().mockResolvedValue(answer);
    Object.assign(api, { deleteProject });
    Object.assign(env, { projectsUi: { selectedProjectId: selected, navigationByProject }, saveProjectsUi: vi.fn(), leaveProjectViews: vi.fn(), placeholder });
    const flows = flowsOf();
    vi.spyOn(flows, 'confirmRemoveProject').mockResolvedValue(true);
    await flows.removeProjectFlow(project());
    return { places: [...navigationByProject.keys()], placeholder, asked: deleteProject };
  }

  test('what was composed of its Overview and its place go with it, and its page when it is on screen', async () => {
    const { places, placeholder } = await remove(null, 'p1');
    expect([h.dropped, places]).toEqual([['p1'], ['p2']]);
    expect(env.projectsUi?.selectedProjectId).toBeNull();
    expect([env.saveProjectsUi, env.leaveProjectViews, env.loadProjects].map((fn) => vi.mocked(must(fn)).mock.calls.length)).toEqual([1, 1, 1]);
    expect(placeholder.style.display).toBe('');
  });

  test('another project on screen stays there', async () => {
    const { places, placeholder } = await remove({ ok: true }, 'p2');
    expect([h.dropped, places, placeholder.style.display]).toEqual([['p1'], ['p2'], 'none']);
    expect(env.projectsUi?.selectedProjectId).toBe('p2');
    expect(env.leaveProjectViews).not.toHaveBeenCalled();
  });

  test('one that main could not delete keeps everything, and the user is told why', async () => {
    const { places } = await remove({ error: 'The database is locked.' }, 'p1');
    expect([h.alerts, h.dropped, places]).toEqual([['The database is locked.'], [], ['p1', 'p2']]);
    expect(env.loadProjects).not.toHaveBeenCalled();
  });

  test('without the word nothing is deleted', async () => {
    const deleteProject = vi.fn();
    Object.assign(api, { deleteProject });
    const flows = flowsOf();
    vi.spyOn(flows, 'confirmRemoveProject').mockResolvedValue(false);
    await flows.removeProjectFlow(project());
    expect(deleteProject).not.toHaveBeenCalled();
  });
});

describe('snoozing', () => {
  test('each preset of the submenu snoozes the project until its time; the last row picks a time', async () => {
    const flows = flowsOf();
    const items = flows.snoozeSubmenu(project());
    const presets = items.filter((item) => item.onClick && item.label !== 'Pick a time…');
    expect(presets.length).toBeGreaterThan(0);
    await must(presets.at(0)).onClick?.();
    expect(api.updateProject).toHaveBeenCalledWith('p1', { snoozedUntil: expect.stringContaining('T') as unknown });
    expect(items.at(-1)?.label).toBe('Pick a time…');
    await must(items.at(-1)).onClick?.();
    expect(env.showPromptDialog).toHaveBeenCalledWith(expect.objectContaining({ title: 'Snooze Alpha', type: 'datetime-local' }));
    expect(items.at(-2)).toEqual({ sep: true });
  });

  test('the focus repaint does nothing when the list has no snoozed project, or no project list at all', () => {
    const flows = flowsOf();
    flows.installFocusRepaint();
    window.dispatchEvent(new Event('focus'));
    env.currentProjectTree.mockReturnValue({});
    window.dispatchEvent(new Event('focus'));
    env.currentProjectTree.mockReturnValue({ projects: [{ id: 'p1', name: 'Alpha' }] });
    window.dispatchEvent(new Event('focus'));
    expect(env.renderProjectList).not.toHaveBeenCalled();
  });
});

describe('attaching a folder as a worktree', () => {
  test('a project with no slug asks for the branch with no example, and nothing is attached without one', async () => {
    env.showPromptDialog.mockResolvedValue(null);
    env.projectBranchName = () => null;
    await flowsOf().attachFolderFlow(project(), 'worktree', '/demo/libs');
    expect(env.showPromptDialog).toHaveBeenCalledWith({ title: 'Branch for libs', label: 'Branch name', confirm: 'Attach' });
    expect(env.loadProjects).not.toHaveBeenCalled();
  });

  test('a worktree that is there although its hook failed is attached, and that is said', async () => {
    env.projectBranchName = () => 'alpha';
    Object.assign(api, { attachProjectFolder: vi.fn().mockResolvedValue({ ok: true, warning: 'The worktree is there, but a hook of it failed: no' }) });
    await flowsOf().attachFolderFlow(project(), 'worktree', '/demo/libs');
    expect(h.alerts).toEqual(['The worktree is there, but a hook of it failed: no']);
    expect(env.loadProjects).toHaveBeenCalledTimes(1);
  });
});
