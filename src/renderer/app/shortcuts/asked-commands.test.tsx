// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a window does when the main process asks it for a command of the app
// (asked-commands.ts), and that it says truly whether it could.
import { beforeEach, expect, test, vi } from 'vitest';
import type { AppCommand } from '../../../common/shortcuts/app-commands';
import type { CommandId } from '../../../common/shortcuts/commands';

const h = vi.hoisted(() => ({
  ran: [] as string[],
  say: (name: string) => (...args: unknown[]) => { h.ran.push([name, ...args.map(arg => JSON.stringify(arg))].join(' ')); },
  answer: vi.fn<() => unknown>(),
  listed: true,
  sidebarTab: 'projects',
  project: { id: 'p1' },
  overviewOpen: false,
  projects: [{ id: 'p1' }],
  sessions: new Map<string, object>(),
  open: new Map<string, object>(),
  tab: true,
}));
vi.mock('../../views/palette/palette-commands', () => ({ paletteCommands: () => (h.listed ? ['notifications', 'session-overview', 'commands', 'previous-session', 'next-session', 'back', 'settings', 'new-claude-session'].map(id => ({ id, run: () => { h.ran.push(id); return h.answer(); } })) : []) }));
vi.mock('../../views/palette/settings-commands', () => ({ openSettingsPage: (page: string) => { h.ran.push(`page ${page}`); return Promise.resolve(h.tab); } }));
vi.mock('../../views/project-files/quick-open', () => ({ openCommandPalette: () => { h.ran.push('palette'); } }));
vi.mock('../../views/overview/overview', () => ({ isSessionOverviewOpen: () => h.overviewOpen }));
vi.mock('../../views/projects/drawers-render', () => ({ selectProject: () => {} }));
vi.mock('../../views/sidebar/page-lookups', () => ({ byIdInPage: (id: string) => document.getElementById(id), queryInPage: (selector: string) => document.querySelector(selector) }));
vi.mock('../../views/sidebar/reveal', () => ({ withReveal: h.say }));
vi.mock('../shell/open-in-app', () => ({ openInApp: h.say('open') }));
vi.mock('../shell/state', () => ({ app: { get activeTab() { return h.sidebarTab; }, cachedProjectTree: { get projects() { return h.projects; } } }, openSessions: h.open, sessionMap: () => h.sessions }));
vi.mock('./bindings', () => ({ DIALOGS: '.dialog' }));
vi.mock('../../views/project-page/vcs-presence', () => ({ tabWithRepo: (projectId: string, tab: string) => (projectId === 'p1' && tab === 'hg' ? 'git' : tab) }));
vi.mock('../nav/current-place', () => ({ currentPlace: () => h.project }));
vi.mock('./new-here', () => ({ projectOf: (place: unknown) => place }));
vi.mock('./run', () => ({ projectTab: (tab: string) => () => { h.ran.push(`tab ${tab}`); return h.tab; } }));

import { runAsked } from './asked-commands';

const command = (id: CommandId): AppCommand => ({ kind: 'command', id });
/** Whether it was done, and what ran for it. */
async function asked(what: AppCommand): Promise<[boolean, string[]]> {
  h.ran = [];
  return [await runAsked(what), h.ran];
}

beforeEach(() => {
  Object.assign(h, { ran: [], listed: true, sidebarTab: 'projects', project: { id: 'p1' }, overviewOpen: false, projects: [{ id: 'p1' }], tab: true });
  h.answer.mockReset();
  h.sessions.clear();
  h.open.clear();
  document.body.replaceChildren();
});

test('a command runs as the palette runs it, and is done unless it says there was nothing to do it on', async () => {
  expect(await asked(command('new-claude-session'))).toEqual([true, ['new-claude-session']]);
  h.answer.mockReturnValue(false);
  expect(await asked(command('new-claude-session'))).toEqual([false, ['new-claude-session']]);
  h.answer.mockResolvedValue(false);
  expect(await asked(command('back'))).toEqual([false, ['back']]);
  h.listed = false;
  expect(await asked(command('settings'))).toEqual([false, []]);
});

test('the palette, which does not list itself, opens', async () => {
  expect(await asked(command('command-palette'))).toEqual([true, ['palette']]);
});

test('what is open stays open: the keys of these would close it', async () => {
  document.body.innerHTML = '<button id="notifications-btn" aria-expanded="false"></button><button id="command-catalog-btn" aria-expanded="false"></button>';
  for (const id of ['notifications', 'commands', 'session-overview'] as const) expect(await asked(command(id))).toEqual([true, [id]]);
  for (const button of document.querySelectorAll('button')) button.setAttribute('aria-expanded', 'true');
  h.overviewOpen = true;
  for (const id of ['notifications', 'commands', 'session-overview'] as const) expect(await asked(command(id))).toEqual([true, []]);
});

test('no next session where none is open', async () => {
  expect(await asked(command('next-session'))).toEqual([false, []]);
  expect(await asked(command('previous-session'))).toEqual([false, []]);
  h.open.set('s1', {});
  expect(await asked(command('next-session'))).toEqual([true, ['next-session']]);
});

test('a project, on the tab it was left on or on another', async () => {
  expect(await asked({ kind: 'project', projectId: 'p1' })).toEqual([true, ['selectProject "p1" {}']]);
  expect(await asked({ kind: 'project', projectId: 'p1', tab: 'git' })).toEqual([true, ['selectProject "p1" {"tab":"git"}']]);
  expect(await asked({ kind: 'project', projectId: 'p1', tab: 'session' })).toEqual([true, ['selectProject "p1" {}', 'tab session']]);
  h.tab = false;
  expect((await asked({ kind: 'project', projectId: 'p1', tab: 'session' }))[0]).toBe(false);
  expect(await asked({ kind: 'project', projectId: 'gone' })).toEqual([false, []]);
});

test('a project from another tab of the sidebar: Projects first, so that what comes next is done in that project', async () => {
  document.body.innerHTML = '<button class="sidebar-tab" data-tab="projects"></button>';
  document.querySelector('button')?.addEventListener('click', () => { h.ran.push('Projects'); });
  h.sidebarTab = 'sessions';
  expect(await asked({ kind: 'project', projectId: 'p1' })).toEqual([true, ['Projects', 'selectProject "p1" {}']]);
  h.sidebarTab = 'projects';
  expect(await asked({ kind: 'project', projectId: 'p1' })).toEqual([true, ['selectProject "p1" {}']]);
});

test('Mercurial in a project that has none: not Git in its place; and no tab where there is no project', async () => {
  expect(await asked({ kind: 'project', projectId: 'p1', tab: 'hg' })).toEqual([false, []]);
  expect(await asked({ kind: 'tab', tab: 'hg' })).toEqual([false, []]);
  Object.assign(h, { project: null });
  expect(await asked({ kind: 'tab', tab: 'git' })).toEqual([false, []]);
});

test('a tab of the project the user is in, a page of Settings, or Settings', async () => {
  expect(await asked({ kind: 'tab', tab: 'todos' })).toEqual([true, ['tab todos']]);
  expect(await asked({ kind: 'settings', page: 'agents' })).toEqual([true, ['page agents']]);
  expect(await asked({ kind: 'settings' })).toEqual([true, ['settings']]);
  h.tab = false;
  expect((await asked({ kind: 'tab', tab: 'plan' }))[0]).toBe(false);
  expect((await asked({ kind: 'settings', page: 'agents' }))[0]).toBe(false);
});

test('a session of the lists, or one that is only open', async () => {
  expect(await asked({ kind: 'session', sessionId: 's1' })).toEqual([false, []]);
  h.sessions.set('s1', {});
  h.open.set('s2', {});
  expect(await asked({ kind: 'session', sessionId: 's1' })).toEqual([true, ['open {"kind":"session","sessionId":"s1"}']]);
  expect((await asked({ kind: 'session', sessionId: 's2' }))[0]).toBe(true);
});

test('nothing under a dialog', async () => {
  document.body.innerHTML = '<div class="dialog"></div>';
  expect(await asked(command('settings'))).toEqual([false, []]);
  expect(await asked({ kind: 'project', projectId: 'p1' })).toEqual([false, []]);
});
