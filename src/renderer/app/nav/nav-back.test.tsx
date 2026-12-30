// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The mouse's back button (nav-back.ts) over a page of its own: the screen on show as it is recorded, the screens it brings
// back (and the ones it cannot), the mouse itself, and the setting that says how far back it goes. The openers it calls
// are stand-ins; the history and the shell's state are the real ones.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { dropApi, setApi } from '../../../../testing/apptest-window';
import { terminalEntry } from '../../../../testing/apptest-entry';
import { must } from '../../../../testing/must';
import { partly } from '../../../../testing/stand-in';
import type { NavEntry, NavHistory } from './nav-history';
import type { WindowApi } from '../../../common/ipc/types';

const mocks = vi.hoisted(() => ({
  navigation: new Map<string, { tab: string; sessionId?: string | null }>(),
  tree: new Set<string>(),
  ui: { selectedProjectId: null as string | null },
  setProjectTab: vi.fn(),
  settings: { closeSettingsViewer: vi.fn(), openSettingsViewer: vi.fn(() => Promise.resolve()) },
  settingsOn: { value: true },
  viewer: { open: vi.fn(), close: vi.fn() },
  viewerOn: { value: true },
  restoreTerminalArea: vi.fn(),
  showSession: vi.fn(),
  showProjectHome: vi.fn(),
  selectProject: vi.fn(),
  openPlan: vi.fn(() => Promise.resolve()),
  currentPlan: { filename: null as string | null },
  failNavigation: { value: false },
  overview: { isUnsaved: false, leave: vi.fn(() => Promise.resolve(true)) },
}));

vi.mock('../../views/projects/helpers-island', () => ({
  projectHelpers: () => ({
    projectNavigation: (id: string) => {
      if (mocks.failNavigation.value) throw new Error('the page is not ready');
      if (!mocks.navigation.has(id)) mocks.navigation.set(id, { tab: 'overview' });
      return mocks.navigation.get(id);
    },
    findTreeProject: (id: string) => mocks.tree.has(id),
    setProjectTab: mocks.setProjectTab,
  }),
  projectsUi: () => mocks.ui,
}));
vi.mock('../../views/settings/SettingsPanel', () => ({ settingsMain: () => (mocks.settingsOn.value ? mocks.settings : null) }));
vi.mock('../../views/task-manager/island', () => ({ processViewerMain: () => (mocks.viewerOn.value ? mocks.viewer : null) }));
vi.mock('../shell/terminal-area', () => ({ restoreTerminalArea: mocks.restoreTerminalArea }));
vi.mock('../../terminal/terminal-manager', () => ({ showSession: mocks.showSession }));
vi.mock('../../views/project-page/routing', () => ({ showProjectHome: mocks.showProjectHome }));
vi.mock('../../views/projects/drawers-render', () => ({ selectProject: mocks.selectProject }));
vi.mock('../../views/plans/controller', () => ({ currentPlan: mocks.currentPlan, openPlan: mocks.openPlan }));
vi.mock('../../views/overview/edit/leave', () => ({ isOverviewUnsaved: () => mocks.overview.isUnsaved, leaveOverview: mocks.overview.leave }));
vi.mock('../../views/sidebar/reveal', () => ({ withReveal: (_name: string, fn: unknown) => fn }));

type Settings = Record<string, unknown> | null | undefined;

/** What the back button keeps its history as (it hands it out as unknown): the model of nav-history.ts. */
function isHistory(value: unknown): value is NavHistory {
  return typeof value === 'object' && value !== null && 'snapshot' in value && 'record' in value && 'clear' in value && 'back' in value;
}

const SIDEBAR_RIGHT = 300;

/** An element of the page the test built. */
function page(id: string): HTMLElement {
  const found = document.getElementById(id);
  if (!found) throw new Error(`no #${id} in the page`);
  return found;
}

// The listeners each installed copy of the module puts on the window and the document: taken off after the test.
const added: Array<{ target: EventTarget; type: string; listener: EventListenerOrEventListenerObject | null; options: AddEventListenerOptions | boolean | undefined }> = [];
const spies: Array<{ mockRestore(): void }> = [];

function trackListeners(target: EventTarget): void {
  const original = target.addEventListener.bind(target);
  spies.push(
    vi.spyOn(target, 'addEventListener').mockImplementation((type, listener, options) => {
      added.push({ target, type, listener, options });
      original(type, listener, options);
    }),
  );
}

let changed: Parameters<WindowApi['onGlobalSettingsChanged']>[0] | null = null;
let getSetting: () => Promise<Settings>;

/** A fresh copy of the module and of the shell's state, as a page that has just loaded. */
async function load() {
  vi.resetModules();
  const nav = await import('./nav-back');
  const { noteScreen } = await import('./note-screen');
  const state = await import('../shell/state');
  return { nav, noteScreen, state };
}

/** The page: the elements the module looks at, the sidebar with its width, and a button for each tab. */
function buildPage() {
  document.body.innerHTML = `
    <div id="sidebar"></div>
    <div id="settings-viewer" style="display: none"></div>
    <div id="process-viewer" style="display: none"></div>
    <div id="plan-viewer" style="display: none"></div>
    <button class="sidebar-tab" data-tab="sessions"></button>
    <button class="sidebar-tab" data-tab="projects"></button>
    <button class="sidebar-tab" data-tab="plans"></button>`;
  page('sidebar').getBoundingClientRect = () => partly<DOMRect>({ right: SIDEBAR_RIGHT });
}

const show = (id: string, on = true) => {
  page(id).style.display = on ? 'block' : 'none';
};

async function settle(): Promise<void> {
  await vi.advanceTimersByTimeAsync(100);
}

beforeEach(() => {
  vi.useFakeTimers();
  trackListeners(window);
  trackListeners(document);
  buildPage();
  mocks.navigation.clear();
  mocks.tree.clear();
  mocks.ui.selectedProjectId = null;
  mocks.settingsOn.value = true;
  mocks.viewerOn.value = true;
  mocks.failNavigation.value = false;
  mocks.currentPlan.filename = null;
  for (const fn of [mocks.setProjectTab, mocks.settings.closeSettingsViewer, mocks.settings.openSettingsViewer, mocks.viewer.open, mocks.viewer.close, mocks.restoreTerminalArea, mocks.showSession, mocks.showProjectHome, mocks.selectProject, mocks.openPlan]) fn.mockClear();
  changed = null;
  getSetting = () => Promise.resolve({ navBackDepth: 20 });
  setApi({
    getSetting: () => getSetting(),
    onGlobalSettingsChanged: (callback) => {
      changed = callback;
      return () => {};
    },
  });
});

afterEach(() => {
  for (const { target, type, listener, options } of added.splice(0)) target.removeEventListener(type, listener, options);
  for (const spy of spies.splice(0)) spy.mockRestore();
  vi.useRealTimers();
  document.body.innerHTML = '';
});

/** Installs the back button on a page that has settled; its handles. */
async function installed() {
  const { nav, state } = await load();
  nav.installNavBack();
  await settle();
  const handle = must(nav.currentNavBack(), 'the back button');
  const history = handle.history;
  if (!isHistory(history)) throw new Error('the back button has no history');
  return { nav, state, handle, history };
}

describe('windows that have no back button', () => {
  test('a project window and a session window have one page and no sidebar: nothing is installed', async () => {
    const { nav, noteScreen, state } = await load();
    state.setProjectWindowInfo({ projectId: 'p1' });
    nav.installNavBack();
    expect(nav.currentNavBack()).toBeNull();
    state.setProjectWindowInfo(null);
    state.setSessionWindowInfo({ sessionId: 's1' });
    nav.installNavBack();
    expect(nav.currentNavBack()).toBeNull();
    state.setSessionWindowInfo(null);
    expect(() => noteScreen()).not.toThrow();
  });
});

describe('the screen on show, as it is recorded', () => {
  test('each screen has its key: a session, a project and its tab, a plan, a page of settings, the Task Manager, any other tab', async () => {
    const { state, handle, history } = await installed();
    const visit = async (change: () => void) => {
      change();
      handle.noteScreen();
      await settle();
      return must(history.snapshot().at(-1), 'the last screen');
    };

    expect((await visit(() => {})).key).toBe('sessions:');
    state.openSessions.set('s1', terminalEntry());
    state.app.activeSessionId = 's1';
    expect((await visit(() => {})).key).toBe('sessions:s1');
    state.app.activeSessionId = 'closed';
    expect((await visit(() => {})).key).toBe('sessions:');

    state.app.activeTab = 'projects';
    expect((await visit(() => {})).key).toBe('projects:');
    mocks.ui.selectedProjectId = 'p1';
    mocks.navigation.set('p1', { tab: 'files' });
    expect(await visit(() => {})).toMatchObject({ key: 'projects:p1:files:', projectId: 'p1', projectTab: 'files', sessionId: null });
    mocks.navigation.set('p1', { tab: 'session', sessionId: 's9' });
    expect((await visit(() => {})).key).toBe('projects:p1:session:s9');
    mocks.navigation.set('p1', { tab: 'session' });
    expect((await visit(() => {})).key).toBe('projects:p1:session:');

    state.app.activeTab = 'plans';
    expect((await visit(() => {})).key).toBe('plans:');
    mocks.currentPlan.filename = 'plan.md';
    expect((await visit(() => {})).key).toBe('plans:');
    show('plan-viewer');
    expect((await visit(() => {})).key).toBe('plans:plan.md');
    show('plan-viewer', false);

    state.app.activeTab = 'stats';
    expect(await visit(() => {})).toMatchObject({ key: 'stats', tab: 'stats' });

    show('process-viewer');
    expect(await visit(() => {})).toMatchObject({ key: 'process', page: 'process' });
    show('process-viewer', false);

    const settingsViewer = page('settings-viewer');
    show('settings-viewer');
    expect((await visit(() => {})).key).toBe('settings:global:');
    settingsViewer.dataset.scope = 'project';
    settingsViewer.dataset.projectPath = '/work/app';
    expect(await visit(() => {})).toMatchObject({ key: 'settings:project:/work/app', scope: 'project', projectPath: '/work/app' });
    show('settings-viewer', false);
    settingsViewer.style.display = '';
    expect((await visit(() => {})).key).toBe('stats');
    page('settings-viewer').remove();
    expect((await visit(() => {})).key).toBe('stats');
  });

  test('a screen that cannot be read yet is left out, and the one before it stays', async () => {
    const { state, handle, history } = await installed();
    state.app.activeTab = 'projects';
    mocks.ui.selectedProjectId = 'p1';
    mocks.failNavigation.value = true;
    const before = history.size;
    handle.noteScreen();
    await settle();
    expect(history.size).toBe(before);
  });

  test('a click anywhere makes it look again, once it settles', async () => {
    const { state, history } = await installed();
    const size = history.size;
    state.app.activeTab = 'plans';
    document.body.click();
    expect(history.size).toBe(size);
    await settle();
    expect(history.size).toBe(size + 1);
  });
});

describe('bringing a screen back', () => {
  /** The history holds `target`; the screen now on show is another one; back goes to the target. */
  async function backTo(target: NavEntry, prepare: (state: Awaited<ReturnType<typeof load>>['state']) => void = () => {}) {
    const made = await installed();
    made.state.app.activeTab = 'stats';
    prepare(made.state);
    // The screen on show is the last one the history holds; the one to go back to is the one before it.
    made.handle.noteScreen();
    await settle();
    const now = must(made.history.snapshot().at(-1), 'the screen on show');
    made.history.clear();
    made.history.record(target);
    made.history.record(now);
    return { ...made, answer: await made.handle.goBack() };
  }

  test('an Overview that was composed and not saved is asked about first: it stays when the user does not leave it', async () => {
    const target: NavEntry = { key: 'process', page: 'process' };
    mocks.overview.isUnsaved = true;
    mocks.overview.leave.mockResolvedValueOnce(false);
    const { answer, handle } = await backTo(target);
    expect(answer).toBe(false);
    expect(mocks.viewer.open).not.toHaveBeenCalled();
    // Left this time: the same screen comes back, as nothing was taken from the history.
    expect(await handle.goBack()).toBe(true);
    expect(mocks.viewer.open).toHaveBeenCalledTimes(1);
    expect(mocks.overview.leave).toHaveBeenCalledTimes(2);
    mocks.overview.isUnsaved = false;
    // With nowhere to go back to, nothing is asked.
    await backTo(target);
    expect(mocks.overview.leave).toHaveBeenCalledTimes(2);
  });

  test('the Settings page: the one on show is closed, the earlier one opens with its scope and folder', async () => {
    show('settings-viewer');
    show('process-viewer');
    const { answer } = await backTo({ key: 'settings:project:/w', page: 'settings', scope: 'project', projectPath: '/w' });
    expect(answer).toBe(true);
    expect(mocks.settings.closeSettingsViewer).toHaveBeenCalledTimes(1);
    expect(mocks.viewer.close).toHaveBeenCalledTimes(1);
    expect(mocks.settings.openSettingsViewer).toHaveBeenCalledWith('project', '/w');
    mocks.settings.openSettingsViewer.mockClear();
    show('settings-viewer', false);
    show('process-viewer', false);
    await backTo({ key: 'settings:global:', page: 'settings', scope: 'global', projectPath: '' });
    expect(mocks.settings.openSettingsViewer).toHaveBeenCalledWith('global', undefined);
  });

  test('the Task Manager opens again', async () => {
    const { answer } = await backTo({ key: 'process', page: 'process' });
    expect(answer).toBe(true);
    expect(mocks.viewer.open).toHaveBeenCalledTimes(1);
  });

  test('a page whose functions are not there cannot be brought back, and the back button says so', async () => {
    mocks.settingsOn.value = false;
    const viewer = page('settings-viewer');
    viewer.dataset.scope = 'project';
    show('settings-viewer');
    expect((await backTo({ key: 'settings:global:', page: 'settings', scope: 'global', projectPath: '' })).answer).toBe(false);
    show('settings-viewer', false);
    mocks.viewerOn.value = false;
    expect((await backTo({ key: 'process', page: 'process' })).answer).toBe(false);
    show('settings-viewer', false);
    show('process-viewer');
    expect((await backTo({ key: 'sessions:', tab: 'sessions', sessionId: null })).answer).toBe(true);
  });

  test('a session shows again when it is open, the terminal area when the screen had none, and nothing when the session is closed', async () => {
    const open = (state: { openSessions: Map<string, unknown> }) => state.openSessions.set('s1', {});
    expect((await backTo({ key: 'sessions:s1', tab: 'sessions', sessionId: 's1' }, open)).answer).toBe(true);
    expect(mocks.showSession).toHaveBeenCalledWith('s1');
    expect((await backTo({ key: 'sessions:', tab: 'sessions', sessionId: null })).answer).toBe(true);
    expect(mocks.restoreTerminalArea).toHaveBeenCalledTimes(1);
    mocks.showSession.mockClear();
    expect((await backTo({ key: 'sessions:gone', tab: 'sessions', sessionId: 'gone' })).answer).toBe(false);
    expect(mocks.showSession).not.toHaveBeenCalled();
  });

  test('another tab is clicked first, and the one that is on show already is not', async () => {
    const clicked: string[] = [];
    for (const button of document.querySelectorAll<HTMLElement>('.sidebar-tab')) button.addEventListener('click', () => clicked.push(must(button.dataset.tab, 'the tab of the button')));
    await backTo({ key: 'projects:', tab: 'projects', projectId: null });
    expect(clicked).toEqual(['projects']);
    expect(mocks.showProjectHome).toHaveBeenCalledTimes(1);
    clicked.length = 0;
    await backTo({ key: 'sessions:s1', tab: 'sessions', sessionId: 's1' }, (state) => {
      state.app.activeTab = 'sessions';
      state.openSessions.set('s1', terminalEntry());
    });
    expect(clicked).toEqual([]);
    await backTo({ key: 'nothing', tab: 'unknown' });
    expect(clicked).toEqual([]);
  });

  test('a project comes back on its tab, and on its session when the tab is the Session one', async () => {
    mocks.tree.add('p1');
    const { answer } = await backTo({ key: 'projects:p1:files:', tab: 'projects', projectId: 'p1', projectTab: 'files', sessionId: null });
    expect(answer).toBe(true);
    expect(mocks.setProjectTab).toHaveBeenCalledWith('p1', 'files');
    expect(mocks.selectProject).toHaveBeenCalledWith('p1');
    await backTo({ key: 'projects:p1:session:s1', tab: 'projects', projectId: 'p1', projectTab: 'session', sessionId: 's1' }, (state) => {
      state.openSessions.set('s1', terminalEntry());
    });
    expect(mocks.navigation.get('p1')?.sessionId).toBe('s1');
    expect(mocks.setProjectTab).toHaveBeenLastCalledWith('p1', 'session');
  });

  test('a project that was removed, and a project session that is closed, cannot come back', async () => {
    expect((await backTo({ key: 'projects:p9:files:', tab: 'projects', projectId: 'p9', projectTab: 'files' })).answer).toBe(false);
    mocks.tree.add('p1');
    expect((await backTo({ key: 'projects:p1:session:s1', tab: 'projects', projectId: 'p1', projectTab: 'session', sessionId: 's1' })).answer).toBe(false);
    expect((await backTo({ key: 'projects:p1:session:', tab: 'projects', projectId: 'p1', projectTab: 'session', sessionId: null })).answer).toBe(false);
    expect(mocks.selectProject).not.toHaveBeenCalled();
  });

  test('a plan opens again from the plans the app has, and one that is gone does not', async () => {
    const plans = (state: { app: { cachedPlans: unknown[] } }) => {
      state.app.cachedPlans = [{ filename: 'a.md' }, { filename: 'b.md', dir: '/other' }];
    };
    expect((await backTo({ key: 'plans:/other/b.md', tab: 'plans', filename: '/other/b.md' }, plans)).answer).toBe(true);
    expect(mocks.openPlan).toHaveBeenCalledWith({ filename: 'b.md', dir: '/other' });
    mocks.openPlan.mockClear();
    expect((await backTo({ key: 'plans:', tab: 'plans', filename: null }, plans)).answer).toBe(true);
    expect(mocks.openPlan).not.toHaveBeenCalled();
    expect((await backTo({ key: 'plans:gone.md', tab: 'plans', filename: 'gone.md' }, plans)).answer).toBe(false);
  });

  test('a screen that cannot come back is skipped for the one before it, and there is nowhere to go from the first', async () => {
    const { handle, history, state } = await installed();
    state.openSessions.set('s1', terminalEntry());
    history.clear();
    history.record({ key: 'sessions:s1', tab: 'sessions', sessionId: 's1' });
    history.record({ key: 'sessions:gone', tab: 'sessions', sessionId: 'gone' });
    expect(await handle.goBack()).toBe(true);
    expect(mocks.showSession).toHaveBeenCalledWith('s1');
    history.clear();
    expect(await handle.goBack()).toBe(false);
  });
});

describe('the mouse', () => {
  const press = (type: string, init: MouseEventInit = {}) => {
    const event = new MouseEvent(type, { button: 3, clientX: SIDEBAR_RIGHT + 50, cancelable: true, bubbles: true, ...init });
    window.dispatchEvent(event);
    return event;
  };

  test('the back button, to the right of the sidebar, goes back when it is released; pressed, it only keeps the page from seeing it', async () => {
    const { history, state } = await installed();
    state.app.activeTab = 'plans';
    history.clear();
    history.record({ key: 'sessions:', tab: 'sessions', sessionId: null });
    history.record({ key: 'plans:', tab: 'plans', filename: null });
    expect(press('mousedown').defaultPrevented).toBe(true);
    expect(press('auxclick').defaultPrevented).toBe(true);
    expect(mocks.restoreTerminalArea).not.toHaveBeenCalled();
    expect(press('mouseup').defaultPrevented).toBe(true);
    await settle();
    expect(mocks.restoreTerminalArea).toHaveBeenCalledTimes(1);
  });

  test('another button, a pointer over the sidebar, an empty history and a page without sidebar leave it alone', async () => {
    const { history } = await installed();
    history.record({ key: 'a', tab: 'x' });
    history.record({ key: 'b', tab: 'x' });
    expect(press('mouseup', { button: 0 }).defaultPrevented).toBe(false);
    expect(press('mouseup', { clientX: 10 }).defaultPrevented).toBe(false);
    history.setDepth(0);
    expect(press('mouseup').defaultPrevented).toBe(false);
    history.setDepth(20);
    page('sidebar').remove();
    expect(press('mousedown', { clientX: 0 }).defaultPrevented).toBe(true);
  });
});

describe('the setting', () => {
  test('a depth of 0 turns the history off, another number sets how far it goes, and none keeps the default', async () => {
    getSetting = () => Promise.resolve({ navBackDepth: 0 });
    const off = await installed();
    expect(off.history.depth).toBe(0);
    off.handle.noteScreen();
    await settle();
    expect(off.history.size).toBe(0);

    getSetting = () => Promise.resolve({ navBackDepth: 5 });
    const five = await installed();
    expect(five.history.depth).toBe(5);
    expect(five.history.size).toBe(1);

    getSetting = () => Promise.resolve({ other: true });
    const kept = await installed();
    expect(kept.history.depth).toBe(20);
    expect(kept.history.size).toBe(1);
    getSetting = () => Promise.resolve(null);
    expect((await installed()).history.size).toBe(1);
  });

  test('a setting that cannot be read leaves the default depth and still records the first screen', async () => {
    getSetting = () => Promise.reject(new Error('no settings'));
    const { history } = await installed();
    expect(history.depth).toBe(20);
    expect(history.size).toBe(1);
  });

  test('a change of the setting while the page is open is followed, and the change of another setting is not', async () => {
    const { history } = await installed();
    changed?.({ settings: { navBackDepth: 3 }, changed: ['navBackDepth'] });
    expect(history.depth).toBe(3);
    changed?.({ settings: { navBackDepth: 9 }, changed: ['theme'] });
    changed?.({ settings: { navBackDepth: 9 } });
    expect(history.depth).toBe(3);
    changed?.({ changed: ['navBackDepth'] });
    expect(history.depth).toBe(3);
    changed?.({ settings: { navBackDepth: 0 }, changed: ['navBackDepth'] });
    expect(history.depth).toBe(0);
    changed?.({ settings: { navBackDepth: 4 }, changed: ['navBackDepth'] });
    expect(history.depth).toBe(4);
    expect(history.size).toBe(0);
  });

  test('a page without the settings api still has the back button', async () => {
    setApi({});
    const { nav } = await load();
    nav.installNavBack();
    expect(nav.currentNavBack()).not.toBeNull();
    dropApi();
    const second = await load();
    second.nav.installNavBack();
    expect(second.nav.currentNavBack()).not.toBeNull();
  });
});
