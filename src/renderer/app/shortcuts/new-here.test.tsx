// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// New, for where the user is, and the + menu of the place (new-here.ts): what
// each place makes, through the same functions as the app's buttons.
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { layoutRects } from '../../../../testing/apptest-layout';
import { byId, callsOf, must } from '../../../../testing/must';
import { partly } from '../../../../testing/stand-in';
import { setListEnv } from '../../views/projects/list-env';
import type { ListEnv } from '../../views/projects/list-env';
import { closeContextMenu, openContextMenu, showContextMenu } from '../../ui/context-menu';
import { rememberLaunchSpec } from '../../views/split/session-split';
import type { Place } from '../nav/current-place';
import { newHere, newTerminal, openNewMenu, startCli } from './new-here';
import { wireShell } from '../wire/shell';

wireShell();

const world = vi.hoisted(() => ({ place: null as Place | null, other: null as Window | null, newFile: vi.fn() }));
vi.mock('../nav/current-place', () => ({ currentPlace: () => world.place }));
vi.mock('../../ui/overlay-target', async (original) => ({ ...(await original<object>()), lastInWindow: () => world.other }));
vi.mock('../../views/project-files/files-tab', () => ({
  currentFilesRoot: () => '/work/app/docs',
  filesState: () => ({ selected: 'a.md' }),
  selectedFolderOf: () => 'sub',
  explorerNewEntry: world.newFile,
}));

const PROJECT = { id: 'p1', name: 'App', root: '/work/app', defaultCwd: '/work/app/web', sessions: [], tracks: [{ id: 't1', name: 'Build', status: 'active', sessions: [] }] };
const SESSION = { sessionId: 's1', projectPath: '/work/app/web', projectId: 'p1', trackId: 't1', runtime: 'codex' };
const LOOSE = { sessionId: 's2', projectPath: '/elsewhere', runtime: 'claude' };
const TARGET = { projectPath: '/work/app/web', projectId: 'p1', trackId: null, projectName: 'App' };
const env = {
  launchTargetFor: () => TARGET,
  projectForSession: (session: { projectId?: string | null }) => (session.projectId ? { project: PROJECT } : null),
  resolveDefaultSessionOptions: vi.fn(() => Promise.resolve({ model: 'folder-default' })),
  launchNewSession: vi.fn(),
  launchTerminalSession: vi.fn(),
  showNewProjectDialog: vi.fn(),
  showNewSessionDialog: vi.fn(),
  showContextMenu,
  showNewSessionPopover: vi.fn(),
};
let before: ListEnv;
const at = (place: Place | null) => {
  world.place = place;
};
const menu = () => must(openContextMenu());
const settle = () =>
  new Promise((resolve) => {
    setTimeout(resolve, 0);
  });

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  before = setListEnv(partly<ListEnv>(env));
  Object.assign(window, { api: { platform: 'darwin' } });
  world.other = null;
  document.body.innerHTML = '<div id="main"><button id="ws-new"></button><div id="terminal-header"></div></div>';
  // jsdom lays nothing out: everything in the page counts as on screen, unless hidden.
  vi.spyOn(Element.prototype, 'getClientRects').mockImplementation(function rects(this: Element) {
    return layoutRects(this);
  });
});
afterEach(() => {
  closeContextMenu();
  setListEnv(before);
  vi.restoreAllMocks();
});

test('in a session: one like it, with what it was started with, where it is', async () => {
  rememberLaunchSpec('s1', { projectPath: '/work/app/web' }, { runtime: 'codex', model: 'gpt-x', permissionMode: 'plan', initialPrompt: 'once' });
  at({ kind: 'session', session: SESSION });
  expect(newHere()).toBe(true);
  await settle();
  expect(env.launchNewSession).toHaveBeenCalledWith({ projectPath: '/work/app/web', projectId: 'p1', trackId: 't1' }, { runtime: 'codex', model: 'gpt-x', permissionMode: 'plan' });
});

test('in a plain terminal: another one in its folder', async () => {
  at({ kind: 'session', session: { ...SESSION, type: 'terminal' } });
  newHere();
  await settle();
  expect(env.launchTerminalSession).toHaveBeenCalledWith({ projectPath: '/work/app/web', projectId: 'p1', trackId: 't1' });
  expect(env.launchNewSession).not.toHaveBeenCalled();
});

test('in a terminal of a CLI the user added: another one of it', async () => {
  const otherCli = { id: 'mine', name: 'Mine' };
  at({ kind: 'session', session: { ...SESSION, type: 'terminal', otherCli } });
  newHere();
  await settle();
  expect(env.launchTerminalSession).toHaveBeenCalledWith({ projectPath: '/work/app/web', projectId: 'p1', trackId: 't1', otherCli });
});

test.each(['overview', 'git', 'settings', 'session'])("on a project's %s tab: the first of its + menu", async (tab) => {
  at({ kind: 'project', project: PROJECT, tab });
  newHere();
  await settle();
  expect(env.launchNewSession).toHaveBeenCalledWith(TARGET, { model: 'folder-default', runtime: 'claude' });
});

test('on Files, Plan and Todos: a file, a phase, a todo, as their buttons do', () => {
  const pressed = vi.fn();
  for (const id of ['plan-phase-add', 'plan-todo-add']) {
    const button = document.createElement('button');
    button.id = id;
    button.onclick = () => {
      pressed(id);
    };
    document.body.append(button);
  }
  for (const tab of ['plan', 'todos']) {
    at({ kind: 'project', project: PROJECT, tab });
    newHere();
  }
  expect(callsOf(pressed)).toEqual([['plan-phase-add'], ['plan-todo-add']]);
  // A plan that can only be read has no button: nothing, and it says so.
  byId('plan-phase-add').remove();
  at({ kind: 'project', project: PROJECT, tab: 'plan' });
  expect(newHere()).toBe(false);
  at({ kind: 'project', project: PROJECT, tab: 'files' });
  expect(newHere()).toBe(true);
  expect(world.newFile).toHaveBeenCalledWith(PROJECT, '/work/app/docs', 'sub', 'file');
  expect(env.launchNewSession).not.toHaveBeenCalled();
});

test('in the list of projects: a project; anywhere else nothing, and each says so', () => {
  at({ kind: 'projects' });
  expect(newHere()).toBe(true);
  expect(env.showNewProjectDialog).toHaveBeenCalledTimes(1);
  at(null);
  expect([newHere(), openNewMenu(), newTerminal(), startCli('codex')]).toEqual([false, false, false, false]);
  at({ kind: 'projects' });
  expect(openNewMenu()).toBe(false);
  expect(env.showNewProjectDialog).toHaveBeenCalledTimes(1);
  expect(env.launchNewSession).not.toHaveBeenCalled();
  expect(openContextMenu()).toBeNull();
});

test("a session of a CLI and a terminal start in the project's folder, or in the session's outside any project", async () => {
  at({ kind: 'session', session: SESSION });
  expect([startCli('opencode'), newTerminal()]).toEqual([true, true]);
  at({ kind: 'session', session: LOOSE });
  startCli('claude');
  newTerminal();
  await settle();
  const loose = { projectPath: '/elsewhere', projectId: null, trackId: null };
  expect(callsOf(env.launchNewSession)).toEqual([
    [TARGET, { model: 'folder-default', runtime: 'opencode' }],
    [loose, { model: 'folder-default', runtime: 'claude' }],
  ]);
  expect(callsOf(env.launchTerminalSession)).toEqual([[TARGET], [loose]]);
});

test('the + menu of the project, under its button, chosen in with the keys', () => {
  const button = byId('ws-new');
  button.getBoundingClientRect = () => partly<DOMRect>({ left: 100, top: 20, bottom: 40 });
  for (const place of [
    { kind: 'project', project: PROJECT, tab: 'git' },
    { kind: 'session', session: SESSION },
  ] as Place[]) {
    at(place);
    expect(openNewMenu()).toBe(true);
    expect(menu().style.left).toBe('100px');
    expect([...menu().querySelectorAll('.ctx-label')].map((label) => label.textContent)).toEqual(expect.arrayContaining(['Claude', 'Codex', 'OpenCode', 'Terminal', 'Build']));
    expect(document.activeElement).toBe(menu().querySelector('.ctx-item'));
  }
});

test("with neither button nor header on screen it opens at the top of the page, or of the sidebar's window", () => {
  at({ kind: 'project', project: PROJECT, tab: 'git' });
  byId('ws-new').hidden = true;
  byId('terminal-header').hidden = true;
  byId('main').getBoundingClientRect = () => partly<DOMRect>({ left: 300, top: 0 });
  openNewMenu();
  expect(menu().style.left).toBe('312px');
  world.other = window;
  openNewMenu();
  expect(menu().style.left).toBe('12px');
});

test('a session in no project has the + menu of its folder', () => {
  at({ kind: 'session', session: LOOSE });
  env.showNewSessionPopover.mockImplementation(() => {
    document.body.insertAdjacentHTML('beforeend', '<div class="new-session-popover"><button class="popover-option">Claude</button></div>');
  });
  expect(openNewMenu()).toBe(true);
  expect(env.showNewSessionPopover).toHaveBeenCalledWith({ projectPath: '/elsewhere', projectId: null, trackId: null }, document.getElementById('ws-new'));
  expect(document.activeElement).toHaveTextContent('Claude');
});
