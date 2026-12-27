// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where the user is (current-place.ts): a session, a project and its tab, the
// list of projects, or nowhere in particular.
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { byId } from '../../../../testing/must';
import { partly } from '../../../../testing/stand-in';
import type { TerminalEntry } from '../../terminal/terminal-manager';
import { app, openSessions, sessionMap, setProjectWindowInfo, setSessionWindowInfo } from '../shell/state';
import { currentFolder, currentPlace, placeInFront } from './current-place';

const world = vi.hoisted(() => ({ selected: null as null | { id: string; root: string }, tab: 'overview' }));
vi.mock('../../views/projects/helpers-island', () => ({
  projectHelpers: () => ({ selectedProject: () => world.selected, projectTab: () => world.tab }),
}));

const S1 = { sessionId: 's1', projectPath: '/work/app/web', runtime: 'codex' };
const P1 = { id: 'p1', root: '/work/app' };
const show = (id: string, shown: boolean) => {
  byId(id).style.display = shown ? 'flex' : 'none';
};
/** The terminal of S1, on screen or behind another page. */
function terminal(visible: boolean): void {
  const element = document.createElement('div');
  element.className = visible ? 'terminal-container visible' : 'terminal-container';
  openSessions.set('s1', partly<TerminalEntry>({ element, session: S1 }));
}

beforeEach(() => {
  document.body.innerHTML = '<div id="settings-viewer"></div><div id="process-viewer"></div><div id="terminal-area"></div>';
  show('settings-viewer', false);
  show('process-viewer', false);
  sessionMap().set('s1', S1);
  Object.assign(world, { selected: null, tab: 'overview' });
  app.activeTab = 'sessions';
  app.activeSessionId = null;
});
afterEach(() => {
  openSessions.clear();
  sessionMap().clear();
  setProjectWindowInfo(null);
  setSessionWindowInfo(null);
});

test('the session in front, on the Sessions tab, running or stopped', () => {
  expect(currentPlace()).toBeNull();
  expect(currentFolder()).toBeNull();
  app.activeSessionId = 's1';
  expect(currentPlace()).toEqual({ kind: 'session', session: S1 });
  expect(currentFolder()).toBe('/work/app/web');
  app.activeSessionId = 'gone';
  expect(currentPlace()).toBeNull();
  sessionMap().set('s2', { sessionId: 's2' }); // its folder is not known
  app.activeSessionId = 's2';
  expect(currentFolder()).toBeNull();
});

test('a terminal the lists do not have yet is still a session', () => {
  terminal(true);
  sessionMap().clear();
  app.activeSessionId = 's1';
  expect(currentPlace()).toEqual({ kind: 'session', session: S1 });
});

test('on the Projects tab: the list, a project and its tab, its session', () => {
  app.activeTab = 'projects';
  expect(currentPlace()).toEqual({ kind: 'projects' });
  expect(currentFolder()).toBeNull();
  world.selected = P1;
  app.activeSessionId = 's1'; // left running behind the page
  world.tab = 'files';
  expect(currentPlace()).toEqual({ kind: 'project', project: P1, tab: 'files' });
  expect(currentFolder()).toBe('/work/app');
  world.tab = 'session';
  expect(currentPlace()).toEqual({ kind: 'session', session: S1 });
  app.activeSessionId = null;
  expect(currentPlace()).toEqual({ kind: 'project', project: P1, tab: 'session' });
});

test('Settings and the Task Manager over a session are nowhere', () => {
  app.activeSessionId = 's1';
  for (const id of ['settings-viewer', 'process-viewer']) {
    show(id, true);
    expect(currentPlace(), id).toBeNull();
    show(id, false);
  }
});

test('Plans and Files leave the session on screen: there the user still is', () => {
  app.activeSessionId = 's1';
  for (const tab of ['plans', 'memory']) {
    app.activeTab = tab;
    terminal(true);
    expect(currentPlace(), tab).toEqual({ kind: 'session', session: S1 });
    show('terminal-area', false);
    expect(currentPlace(), tab).toBeNull();
    show('terminal-area', true);
    terminal(false);
    expect(currentPlace(), tab).toBeNull();
  }
  app.activeSessionId = null;
  app.activeTab = 'stats';
  expect(currentPlace()).toBeNull();
});

test("a session's window is in its session, a project's in its project", () => {
  app.activeTab = 'projects';
  app.activeSessionId = 's1';
  setSessionWindowInfo({ sessionId: 's1' });
  expect(currentPlace()).toEqual({ kind: 'session', session: S1 });
  setSessionWindowInfo(null);
  setProjectWindowInfo({ projectId: 'p1' });
  Object.assign(world, { selected: P1, tab: 'plan' });
  expect(currentPlace()).toEqual({ kind: 'project', project: P1, tab: 'plan' });
  world.selected = null;
  expect(currentPlace()).toBeNull();
});

test('what is in front, in words for who asks: a session, a project and its tab, or the page that covers them', () => {
  app.activeSessionId = 's1';
  expect(placeInFront()).toEqual({ view: 'session', sessionId: 's1' });
  app.activeTab = 'projects';
  expect(placeInFront()).toEqual({ view: 'projects' });
  Object.assign(world, { selected: P1, tab: 'plan' });
  expect(placeInFront()).toEqual({ view: 'project', projectId: 'p1', tab: 'plan' });
  show('process-viewer', true);
  expect(placeInFront()).toEqual({ view: 'task-manager' });
  show('settings-viewer', true);
  expect(placeInFront()).toEqual({ view: 'settings' });
  show('settings-viewer', false);
  show('process-viewer', false);
  app.activeSessionId = null;
  for (const [tab, view] of [
    ['memory', 'files'],
    ['stats', 'stats'],
    ['sessions', 'sessions'],
  ] as const) {
    app.activeTab = tab;
    expect(placeInFront()).toEqual({ view });
  }
});
