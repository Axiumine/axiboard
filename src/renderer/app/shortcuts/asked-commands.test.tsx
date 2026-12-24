// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a window does when the main process asks it for a command of the app
// (asked-commands.ts): that it says truly whether it could, and that nothing
// starts, asks or happens after it said it could not.
import { beforeEach, expect, test, vi } from 'vitest';
import type { AppCommand, AppCommandDone } from '../../../common/shortcuts/app-commands';
import type { CommandId } from '../../../common/shortcuts/commands';

interface Session { sessionId: string; type?: string; archived?: number }
interface Entry { session: Session; closed: boolean; shadow?: boolean }

const h = vi.hoisted(() => ({
  ran: [] as string[],
  say: (name: string) => (...args: unknown[]) => { h.ran.push([name, ...args.map(arg => JSON.stringify(arg))].join(' ')); },
  answer: vi.fn<() => unknown>(),
  sidebarTab: 'projects',
  place: null as object | null,
  overviewOpen: false,
  unsaved: false,
  plan: null as { isDirty: () => boolean } | null,
  projects: [{ id: 'p1' }, { id: 'p2' }],
  sessions: new Map<string, object>(),
  open: new Map<string, object>(),
  /** The sessions that run, as the main process knows them. */
  live: new Set<string>(),
  /** The open sessions of the list on screen, in its order. */
  listed: [] as string[],
  hasSessions: false,
  remembered: null as object | null,
  /** The tab the project's page is on once its button was pressed. */
  shownTab: 'session',
  repos: ['git'],
  tab: true,
  ownWindow: false,
  away: false,
  /** Runs while the window looks whether it can be done. */
  looking: () => {},
}));
vi.mock('../../views/palette/palette-commands', () => ({
  paletteCommands: () => ['notifications', 'session-overview', 'commands', 'previous-session', 'next-session', 'chat-terminal', 'session-window', 'back', 'settings', 'search', 'tab-plans', 'tab-stats', 'rename', 'voice']
    .map(id => ({ id, run: () => { h.ran.push(id); return h.answer(); } })),
}));
vi.mock('../../views/palette/settings-commands', () => ({ openSettingsPage: (page: string) => { h.ran.push(`page ${page}`); return Promise.resolve(h.tab); } }));
vi.mock('../../views/project-files/quick-open', () => ({ openCommandPalette: () => { h.ran.push('palette'); } }));
vi.mock('../../views/project-files/files-tab', () => ({
  filesRoots: ({ id }: { id: string }) => [{ path: `/work/${id}` }, { path: '/work/api' }],
  filesUi: ({ id }: { id: string }) => ({ set root(folder: string) { h.ran.push(`root of ${id} ${folder}`); } }),
  openFileInProjectEditor: ({ id }: { id: string }, rel: string, { root }: { root: string }) => { h.ran.push(`file of ${id} ${root} ${rel}`); },
}));
vi.mock('../../views/grid/grid-view', () => ({ getOrderedOpenSessionIds: () => h.listed }));
vi.mock('../../views/overview/overview', () => ({ isSessionOverviewOpen: () => h.overviewOpen }));
vi.mock('../../views/overview/edit/leave', () => ({ isOverviewUnsaved: () => h.unsaved }));
vi.mock('../../views/projects/drawers-render', () => ({ selectProject: () => {} }));
vi.mock('../../views/projects/helpers-island', () => ({ projectHelpers: () => ({ projectTabSession: () => h.remembered, projectTab: () => h.shownTab }) }));
vi.mock('../../views/sessions-tab/sessions-tab', () => ({ projectHasOpenSessions: () => h.hasSessions }));
vi.mock('../../views/stopped-session/stopped-session', () => ({ isSessionLive: (id: string) => { h.looking(); return Promise.resolve(h.live.has(id)); } }));
vi.mock('../../views/sidebar/page-lookups', () => ({ byIdInPage: (id: string) => document.getElementById(id), queryInPage: (selector: string) => document.querySelector(selector) }));
vi.mock('../../views/sidebar/reveal', () => ({ withReveal: h.say }));
vi.mock('../shell/core', () => ({ planPanel: () => h.plan }));
vi.mock('../shell/open-in-app', () => ({ openInApp: h.say('open') }));
vi.mock('../shell/projects', () => ({ loadProjects: (how: object) => { h.ran.push(`lists ${JSON.stringify(how)}`); h.looking(); return Promise.resolve(); } }));
vi.mock('../shell/state', () => ({ app: { get activeTab() { return h.sidebarTab; }, cachedProjectTree: { get projects() { return h.projects; } } }, openSessions: h.open, sessionMap: () => h.sessions }));
vi.mock('../shell/window-mode', () => ({ sessionWindow: () => h.ownWindow }));
vi.mock('./bindings', () => ({ DIALOGS: '.dialog' }));
vi.mock('../../views/project-page/vcs-presence', () => ({
  refreshVcs: (project: { id: string }, how: object) => { h.looking(); expect([project.id, how]).toEqual([project.id, { force: true }]); return Promise.resolve(); },
  tabWithRepo: (_id: string, tab: string) => (h.repos.includes(tab) ? tab : h.repos[0] ?? 'overview'),
}));
vi.mock('../nav/current-place', () => ({ currentPlace: () => h.place }));
vi.mock('./new-here', () => ({ projectOf: (place: { project?: object } | null) => place?.project ?? null }));
vi.mock('./run', () => ({ projectTab: (tab: string) => () => { h.ran.push(`tab ${tab}`); return h.tab; }, sidebarIsAway: () => h.away }));

import { isVoicePanelOpen } from '../../views/voice/open-state';
import { runAsked } from './asked-commands';

const command = (id: CommandId): AppCommand => ({ kind: 'command', id });
/** What it answers, and what ran for it. */
async function asked(what: AppCommand, until = Date.now() + 1000): Promise<[AppCommandDone, string[]]> {
  h.ran = [];
  return [await runAsked({ ...what, until }), h.ran];
}
const NOTHING = [false, []];

/** A session of the lists; `closed`: its terminal is here, and has ended or not. */
function session(sessionId: string, more: Partial<Session> = {}, entry?: Omit<Entry, 'session'>): Session {
  const made = { sessionId, ...more };
  h.sessions.set(sessionId, made);
  if (entry) h.open.set(sessionId, { session: made, ...entry });
  return made;
}
const inSession = (of: Session): void => { h.place = { kind: 'session', session: of }; };
const api = { focusSidebarWindow: vi.fn(() => { h.ran.push('sidebar in front'); return Promise.resolve(true); }), getActivitySettings: vi.fn<() => Promise<object>>() };

beforeEach(() => {
  Object.assign(h, {
    ran: [], sidebarTab: 'projects', place: { kind: 'project', project: { id: 'p1' }, tab: 'overview' }, overviewOpen: false, unsaved: false, plan: null,
    listed: [], hasSessions: true, remembered: null, shownTab: 'session', repos: ['git'], tab: true, ownWindow: false, away: false, looking: () => {},
  });
  h.answer.mockReset();
  for (const each of [h.sessions, h.open, h.live]) each.clear();
  document.body.replaceChildren();
  Object.assign(window, { api });
});

test('a command runs as the palette runs it, and is done unless it says there was nothing to do it on', async () => {
  expect(await asked(command('rename'))).toEqual([true, ['rename']]);
  h.answer.mockReturnValue(false);
  expect(await asked(command('rename'))).toEqual([false, ['rename']]);
  h.answer.mockResolvedValue(false);
  expect(await asked(command('back'))).toEqual([false, ['back']]);
  // What the palette does not list where the user is.
  expect(await asked(command('new-track'))).toEqual(NOTHING);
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

test('the voice\'s panel opens, and stays open when it is asked for again', async () => {
  isVoicePanelOpen.set(false);
  expect(await asked(command('voice'))).toEqual([true, ['voice']]);
  isVoicePanelOpen.set(true);
  expect(await asked(command('voice'))).toEqual([true, []]);
  isVoicePanelOpen.set(false);
});

test('the next session is another one than the one in front', async () => {
  expect(await asked(command('next-session'))).toEqual(NOTHING);
  h.listed = ['s1'];
  expect(await asked(command('next-session'))).toEqual([true, ['next-session']]);
  inSession(session('s1'));
  expect(await asked(command('next-session'))).toEqual(NOTHING);
  h.listed = ['s1', 's2'];
  expect(await asked(command('previous-session'))).toEqual([true, ['previous-session']]);
  h.ownWindow = true;
  expect(await asked(command('previous-session'))).toEqual(NOTHING);
});

test('a window for a session that runs, or that has one; never for a stopped one, which it would start again', async () => {
  expect(await asked(command('session-window'))).toEqual(NOTHING);
  inSession(session('s1', {}, { closed: true }));
  expect(await asked(command('session-window'))).toEqual(NOTHING);
  h.live.add('s1');
  expect(await asked(command('session-window'))).toEqual([true, ['session-window']]);
  h.live.clear();
  inSession(session('s2', {}, { closed: false, shadow: true }));
  expect(await asked(command('session-window'))).toEqual([true, ['session-window']]);
});

test('Chat and Terminal of a session that is open here: from a stopped one they would be another\'s', async () => {
  expect(await asked(command('chat-terminal'))).toEqual(NOTHING);
  inSession(session('s1'));
  expect(await asked(command('chat-terminal'))).toEqual(NOTHING);
  inSession(session('s1', {}, { closed: true }));
  expect(await asked(command('chat-terminal'))).toEqual(NOTHING);
  inSession(session('s1', {}, { closed: false }));
  expect(await asked(command('chat-terminal'))).toEqual([true, ['chat-terminal']]);
});

test('a session of the lists, or one that is only open', async () => {
  expect(await asked({ kind: 'session', sessionId: 's1' })).toEqual(NOTHING);
  // Stopped or put away, a session of an agent shows its messages.
  session('s1', { archived: 1 });
  h.open.set('s2', { session: { sessionId: 's2' }, closed: false });
  expect(await asked({ kind: 'session', sessionId: 's1' })).toEqual([true, ['open {"kind":"session","sessionId":"s1"}']]);
  expect((await asked({ kind: 'session', sessionId: 's2' }))[0]).toBe(true);
});

test('a session that has just started is in the lists once they are read again', async () => {
  h.live.add('new').add('lost');
  h.looking = () => { if (h.ran.length) session('new'); };
  expect(await asked({ kind: 'session', sessionId: 'new' })).toEqual([true, ['lists {"reason":"sessions"}', 'open {"kind":"session","sessionId":"new"}']]);
  expect(await asked({ kind: 'session', sessionId: 'lost' })).toEqual([false, ['lists {"reason":"sessions"}']]);
});

test('a terminal that ended is not started again, and one put away is not brought back', async () => {
  session('t1', { type: 'terminal' }, { closed: true });
  expect(await asked({ kind: 'session', sessionId: 't1' })).toEqual(NOTHING);
  h.live.add('t1').add('t2');
  expect(await asked({ kind: 'session', sessionId: 't1' })).toEqual([true, ['open {"kind":"session","sessionId":"t1"}']]);
  session('t2', { type: 'terminal', archived: 1 });
  expect(await asked({ kind: 'session', sessionId: 't2' })).toEqual(NOTHING);
});

test('a project, on the tab it was left on or on another', async () => {
  expect(await asked({ kind: 'project', projectId: 'p1' })).toEqual([true, ['selectProject "p1" {}']]);
  expect(await asked({ kind: 'project', projectId: 'p1', tab: 'git' })).toEqual([true, ['selectProject "p1" {"tab":"git"}']]);
  expect(await asked({ kind: 'project', projectId: 'p1', tab: 'session' })).toEqual([true, ['selectProject "p1" {}', 'tab session']]);
  h.tab = false;
  expect((await asked({ kind: 'project', projectId: 'p1', tab: 'session' }))[0]).toBe(false);
  expect(await asked({ kind: 'project', projectId: 'gone' })).toEqual(NOTHING);
});

test('a project from another tab of the sidebar: Projects first, so that what comes next is done in that project', async () => {
  document.body.innerHTML = '<button class="sidebar-tab" data-tab="projects"></button>';
  document.querySelector('button')?.addEventListener('click', () => { h.ran.push('Projects'); });
  h.sidebarTab = 'sessions';
  expect(await asked({ kind: 'project', projectId: 'p1' })).toEqual([true, ['Projects', 'selectProject "p1" {}']]);
  h.sidebarTab = 'projects';
  expect(await asked({ kind: 'project', projectId: 'p1' })).toEqual([true, ['selectProject "p1" {}']]);
});

test('a file, in the editor of its project, with its folder to the front', async () => {
  const file: AppCommand = { kind: 'file', projectId: 'p2', folder: '/work/api', path: 'src/index.ts' };
  expect(await asked(file)).toEqual([true, ['root of p2 /work/api', 'selectProject "p2" {"tab":"files"}', 'file of p2 /work/api src/index.ts']]);
  for (const other of [{ ...file, folder: '/etc' }, { ...file, projectId: 'gone' }]) expect(await asked(other)).toEqual(NOTHING);
  h.unsaved = true;
  expect(await asked(file)).toEqual(NOTHING);
  h.unsaved = false;
  // The project goes while the window looks whether the file can be shown.
  const { projects } = h;
  const going = asked(file);
  h.projects = [];
  expect(await going).toEqual(NOTHING);
  h.projects = projects;
});

test('a tab of the project the user is in, by its place or by its command; a page of Settings, or Settings', async () => {
  expect(await asked({ kind: 'tab', tab: 'todos' })).toEqual([true, ['tab todos']]);
  expect(await asked(command('project-todos'))).toEqual([true, ['tab todos']]);
  expect(await asked({ kind: 'settings', page: 'agents' })).toEqual([true, ['page agents']]);
  expect(await asked({ kind: 'settings' })).toEqual([true, ['settings']]);
  h.tab = false;
  expect((await asked({ kind: 'tab', tab: 'plan' }))[0]).toBe(false);
  expect((await asked({ kind: 'settings', page: 'agents' }))[0]).toBe(false);
  h.place = null;
  expect(await asked({ kind: 'tab', tab: 'git' })).toEqual(NOTHING);
});

test('a repository the project does not have: not the other one in its place', async () => {
  for (const what of [{ kind: 'project', projectId: 'p1', tab: 'hg' }, { kind: 'tab', tab: 'hg' }] as const) expect(await asked(what)).toEqual(NOTHING);
  h.repos = ['hg'];
  expect(await asked(command('project-git'))).toEqual(NOTHING);
  expect(await asked({ kind: 'tab', tab: 'hg' })).toEqual([true, ['tab hg']]);
});

test('Activity, where the project keeps it', async () => {
  const activity = { kind: 'project', projectId: 'p1', tab: 'activity' } as const;
  api.getActivitySettings.mockResolvedValue({ index: true, view: true });
  expect(await asked(activity)).toEqual([true, ['selectProject "p1" {"tab":"activity"}']]);
  for (const settings of [{ index: true, view: false }, { index: false, view: true }, { error: 'No such project.' }]) {
    api.getActivitySettings.mockResolvedValue(settings);
    expect(await asked(activity)).toEqual(NOTHING);
    expect(await asked({ kind: 'tab', tab: 'activity' })).toEqual(NOTHING);
  }
});

test('Sessions of a project with none open: not its Overview in their place', async () => {
  h.hasSessions = false;
  for (const what of [command('project-sessions'), { kind: 'project', projectId: 'p1', tab: 'session' }] as const) expect(await asked(what)).toEqual(NOTHING);
  // One whose messages it was left on.
  h.remembered = { sessionId: 's1' };
  expect(await asked(command('project-sessions'))).toEqual([true, ['tab session']]);
  // The Chat of a project that has terminals alone: its page went to the Overview.
  h.shownTab = 'overview';
  expect((await asked(command('project-sessions')))[0]).toBe(false);
});

test('an Overview that is not saved: nothing that would ask about it first', async () => {
  h.unsaved = true;
  session('s1');
  const leaving = [command('back'), command('project-plan'), { kind: 'tab', tab: 'git' }, { kind: 'project', projectId: 'p1', tab: 'files' }, { kind: 'project', projectId: 'p2' }, { kind: 'session', sessionId: 's1' }] as const;
  for (const what of leaving) expect(await asked(what)).toEqual(NOTHING);
  // It stays where it is, or under the page that opens.
  for (const what of [command('project-overview'), { kind: 'project', projectId: 'p1' }, { kind: 'settings', page: 'agents' }, command('tab-plans')] as const) expect((await asked(what))[0]).toBe(true);
});

test('Back does not ask about a plan being written', async () => {
  h.plan = { isDirty: () => true };
  expect(await asked(command('back'))).toEqual(NOTHING);
  h.plan = { isDirty: () => false };
  expect(await asked(command('back'))).toEqual([true, ['back']]);
});

test('the sidebar in a window of its own comes forward for what is done in it, and only for that', async () => {
  for (const id of ['search', 'tab-stats', 'notifications'] as const) expect(await asked(command(id))).toEqual([true, [id]]);
  h.away = true;
  for (const id of ['search', 'tab-stats', 'notifications'] as const) expect(await asked(command(id))).toEqual(['in-sidebar', [id, 'sidebar in front']]);
  expect(await asked(command('settings'))).toEqual([true, ['settings']]);
  h.answer.mockReturnValue(false);
  expect(await asked(command('search'))).toEqual([false, ['search']]);
});

test('nothing under a dialog, and nothing late: nobody waits for it any more', async () => {
  expect(await asked(command('settings'), Date.now() - 1)).toEqual(NOTHING);
  document.body.innerHTML = '<div class="dialog"></div>';
  expect(await asked(command('settings'))).toEqual(NOTHING);
  expect(await asked({ kind: 'project', projectId: 'p1' })).toEqual(NOTHING);
});

test('what changed while it was looking is seen: a dialog that opened, the time that ran out', async () => {
  h.looking = () => { document.body.innerHTML = '<div class="dialog"></div>'; };
  expect(await asked({ kind: 'tab', tab: 'git' })).toEqual(NOTHING);
  document.body.replaceChildren();
  const now = Date.now();
  const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
  h.looking = () => { clock.mockReturnValue(now + 500); };
  expect(await asked({ kind: 'tab', tab: 'git' }, now + 100)).toEqual(NOTHING);
  clock.mockRestore();
});
