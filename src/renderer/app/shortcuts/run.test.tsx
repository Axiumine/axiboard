// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What each shortcut does (run.ts), and the keys that run it (install.ts): the
// session's, the project's and the app's commands do what their menu rows and
// buttons do, and nothing where those are not there.
import { setAskDialogOpener } from '../../views/agent-profiles/ask-dialog';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { layoutRects } from '../../../../testing/apptest-layout';
import { byId, callsOf } from '../../../../testing/must';
import { unchecked } from '../../../../testing/stand-in';
import { isOfMainWindow } from '../../../common/shortcuts/app-commands';
import { COMMANDS, isCommandId } from '../../../common/shortcuts/commands';
import type { CommandId } from '../../../common/shortcuts/commands';
import { resetKeymapForTests } from '../keymap/keymap';
import { setProjectWindowInfo, setSessionWindowInfo } from '../shell/window-mode';
import { setListEnv } from '../../views/projects/list-env';
import type { ListEnv } from '../../views/projects/list-env';
import { shortcutChanges } from './bindings';
import { installShortcuts } from './install';
import { RUN, RUN_ELSEWHERE } from './run';
import { wireShell } from '../wire/shell';

wireShell();

const world = vi.hoisted(() => ({ place: null as object | null, folder: null as string | null, newHere: vi.fn(), openNewMenu: vi.fn(), newTerminal: vi.fn(), startCli: vi.fn(), selectProject: vi.fn(), goBack: vi.fn(() => true), nav: true, detached: null as Document | null, openPalette: vi.fn(), runAsked: vi.fn() }));
vi.mock('../../views/sidebar/page-lookups', async (original) => ({
  ...(await original<object>()),
  byIdInPage: (id: string) => document.getElementById(id) ?? world.detached?.getElementById(id) ?? null,
}));
vi.mock('../nav/current-place', () => ({ currentPlace: () => world.place, currentFolder: () => world.folder, placeInFront: () => ({ view: 'session', sessionId: 's1' }) }));
vi.mock('./new-here', () => ({
  newHere: world.newHere,
  openNewMenu: world.openNewMenu,
  newTerminal: world.newTerminal,
  startCli: world.startCli,
  projectOf: (place: { project?: object } | null) => place?.project ?? null,
}));
vi.mock('../../views/projects/drawers-render', () => ({ selectProject: world.selectProject }));
const switchChat = vi.hoisted(() => vi.fn());
const closed = vi.hoisted(() => vi.fn());
const askEdit = vi.hoisted(() => vi.fn());
vi.mock('../../views/overview/edit/open-edits', async (original) => ({ ...(await original<object>()), askEdit }));
vi.mock('./close-pane', () => ({ closePane: closed }));
vi.mock('./asked-commands', () => ({ runAsked: world.runAsked }));
const hold = vi.hoisted(() => vi.fn());
vi.mock('../../views/listening/dictate', () => ({ holdToDictate: hold }));
vi.mock('../../views/chat/chat-mode', () => ({ switchChatAndTerminal: switchChat }));
vi.mock('../../views/project-files/quick-open', () => ({ openCommandPalette: world.openPalette }));
vi.mock('../nav/nav-back', async (original) => ({ ...(await original<object>()), currentNavBack: () => (world.nav ? { goBack: world.goBack } : null) }));

const PROJECT = { id: 'p1', name: 'App', root: '/work/app', sessions: [], tracks: [] };
const SESSION = { sessionId: 's1', projectPath: '/work/app', runtime: 'claude', starred: 0, archived: 0 };
const calls: string[] = [];
const split = vi.fn();
let running = true;
/** An argument as the log has it: a session's or a project's id, or what it holds. */
function said(arg: unknown): string {
  if (typeof arg === 'string') return arg;
  const { sessionId, id } = (arg ?? {}) as { sessionId?: string; id?: string };
  return sessionId ?? id ?? JSON.stringify(arg);
}
const splitRow = (label: string) => ({
  label,
  submenu: [
    {
      label: 'Like this session',
      onClick: () => {
        split(label);
      },
    },
  ],
});
const answers: Record<string, unknown> = {
  splitMenuItems: () => [
    splitRow('Split right'),
    splitRow('Split down'),
    {
      label: 'Open in new window',
      onClick: () => {
        split('Open in new window');
      },
    },
  ],
  isSessionRunning: () => running,
  projectForSession: () => null,
  isDismissibleSession: () => null,
  starIconSvg: () => '',
  launchMenuItems: undefined,
  responseReadySessions: undefined,
};
/** The menus' environment: every other function they call says its name. */
const env = new Proxy(answers, {
  get: (_target, name: string) =>
    name in answers
      ? answers[name]
      : (...args: unknown[]) => {
          calls.push([name, ...args.map(said)].join(' '));
        },
});
let before: ListEnv;
let asked: (id: number) => void;
let commandAsked: (id: number, command: object) => void;
const openVoiceWindow = vi.fn(() => Promise.resolve());
const api = {
  openVoiceWindow,
  platform: 'darwin',
  getShortcuts: () => Promise.resolve({}),
  pauseShortcuts: () => Promise.resolve(),
  onShortcutsChanged: () => () => {},
  focusSidebarWindow: vi.fn(),
  onPlaceFolderAsked: (callback: typeof asked) => {
    asked = callback;
    return () => {};
  },
  answerPlaceFolder: vi.fn(),
  onAppCommandAsked: (callback: typeof commandAsked) => {
    commandAsked = callback;
    return () => {};
  },
  answerAppCommand: vi.fn(),
  askTabWindow: vi.fn<(...args: unknown[]) => Promise<boolean>>(),
  // New agent opens its menu of templates.
  getAgentTemplates: () => Promise.resolve([]),
};
const runs: Partial<Record<CommandId, () => unknown>> = RUN;
const run = (id: CommandId) => {
  calls.length = 0;
  runs[id]?.();
  return [...calls];
};
/** The page holds only this. */
const page = (...elements: HTMLElement[]) => {
  document.body.replaceChildren(...elements);
};
const made = (tag: string, props: Partial<HTMLInputElement> = {}, data: DOMStringMap = {}) => {
  const el = document.createElement(tag);
  Object.assign(el, props);
  Object.assign(el.dataset, data);
  return el;
};
/** The page is parsed. */
const start = () => {
  installShortcuts();
  document.dispatchEvent(new Event('DOMContentLoaded'));
};
const press = (over: KeyboardEventInit) => {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...over });
  document.body.dispatchEvent(event);
  return event.defaultPrevented;
};

beforeEach(() => {
  vi.clearAllMocks();
  before = setListEnv(unchecked<ListEnv>(env));
  Object.assign(window, { api });
  Object.assign(world, { place: null, folder: null, nav: true });
  running = true;
  shortcutChanges.set({});
  page();
  vi.spyOn(Element.prototype, 'getClientRects').mockImplementation(function rects(this: Element) {
    return layoutRects(this);
  });
});
afterEach(() => {
  resetKeymapForTests();
  setListEnv(before);
  setProjectWindowInfo(null);
  setSessionWindowInfo(null);
  setAskDialogOpener(null);
  vi.restoreAllMocks();
});

test('every command of Settings runs something, here or where it always did', () => {
  const handled = [...Object.keys(RUN), ...RUN_ELSEWHERE];
  expect(handled).toHaveLength(COMMANDS.length);
  expect(new Set(handled)).toEqual(new Set(COMMANDS.map(({ id }) => id)));
});

test('the session in front: what its menu does', () => {
  world.place = { kind: 'session', session: SESSION };
  expect(run('stop')).toEqual(['confirmAndStopSession s1']);
  expect(run('rename')).toEqual(['renameSessionFlow s1']);
  expect(run('star')).toEqual(['toggleSessionStar s1']);
  expect(run('archive')).toEqual(['toggleArchiveSession s1']);
  expect(run('unread')).toEqual(['markUnread s1', 'refreshSidebar']);
  expect(run('messages')).toEqual(['showJsonlViewer s1']);
  expect(run('fork')[0]).toMatch(/^forkSession s1/);
  for (const id of ['split-right', 'split-down', 'session-window'] as const) run(id);
  expect(callsOf(split)).toEqual([['Split right'], ['Split down'], ['Open in new window']]);
});

/** The commands that say there is nothing here to do them on. */
const nothingFor = (ids: readonly CommandId[]) => ids.filter((id) => RUN[id]?.() === false);

test("the voice's window opens from every window of the app", () => {
  expect(RUN.voice?.()).toBe(true);
  setSessionWindowInfo({ sessionId: 's1' });
  expect(RUN.voice?.()).toBe(true);
  expect(openVoiceWindow).toHaveBeenCalledTimes(2);
});

test('a command with nothing here to do it on says so', () => {
  const ids = Object.keys(RUN).filter(isCommandId);
  // The list of projects is a click away from everywhere; what new-here.ts answers is in new-here.test.tsx.
  const elsewhere = ['new-project', 'voice', 'new', 'new-menu', 'new-claude-session', 'new-codex-session', 'new-opencode-session', 'new-terminal'];
  world.nav = false;
  expect(nothingFor(ids)).toEqual(ids.filter((id) => !elsewhere.includes(id)));
  world.place = { kind: 'session', session: SESSION, project: PROJECT };
  running = false;
  expect(nothingFor(['stop', 'rename', 'split-right', 'chat-terminal', 'project-note', 'edit-overview', 'project-plan'])).toEqual(['stop']);
});

test('what is asked of the main window alone is what the other windows do not have', () => {
  world.place = { kind: 'session', session: SESSION, project: PROJECT };
  page(
    ...['sidebar-collapse-btn', 'sidebar-detach-btn', 'notifications-btn', 'task-manager-tab', 'global-settings-btn', 'search-input'].map((id) => made(id === 'search-input' ? 'input' : 'button', { id })),
    ...['sessions', 'projects', 'agents', 'plans', 'memory', 'stats'].map((tab) => made('button', { className: 'sidebar-tab' }, { tab })),
    ...['overview', 'session', 'plan', 'todos', 'files', 'git'].map((tab) => made('button', { className: 'ws-tab' }, { tab })),
    made('button', { className: 'agp-new-agent' }),
  );
  // A window that can ask an agent: ask-install.tsx puts the dialog there.
  setAskDialogOpener(() => Promise.resolve());
  const ids = Object.keys(RUN).filter(isCommandId);
  expect(nothingFor(ids)).toEqual([]);
  setSessionWindowInfo({ sessionId: 's1' });
  expect(nothingFor(ids)).toEqual(ids.filter((id) => isOfMainWindow({ kind: 'command', id })));
});

test('what the menu does not offer is not done: a stopped session is not stopped, nothing in front, nothing', () => {
  world.place = { kind: 'session', session: SESSION };
  running = false;
  expect(run('stop')).toEqual([]);
  world.place = { kind: 'projects' };
  for (const id of ['stop', 'fork', 'split-right', 'new-track', 'project-note', 'project-git'] as const) expect(run(id), id).toEqual([]);
});

test('Chat and Terminal are switched for the session in front, and for none without one', () => {
  world.place = { kind: 'projects' };
  run('chat-terminal');
  expect(switchChat).not.toHaveBeenCalled();
  world.place = { kind: 'session', session: SESSION };
  run('chat-terminal');
  expect(callsOf(switchChat)).toEqual([['s1']]);
});

test('Close pane closes the pane of the session in front', () => {
  world.place = { kind: 'session', session: SESSION };
  run('close-pane');
  expect(callsOf(closed)).toEqual([['s1']]);
});

test('the project: a track, a schedule, a squad, its note', () => {
  world.place = { kind: 'project', project: PROJECT, tab: 'git' };
  expect(run('new-track')).toEqual(['promptNewTrack p1']);
  expect(run('new-schedule')).toEqual([expect.stringMatching(/^showScheduleDialog .*"projectId":"p1"/)]);
  expect(run('new-squad')).toEqual(['showSquadDialog p1']);
  expect(run('project-note')).toEqual(['openProjectNote p1']);
});

test('new sessions and terminals, each CLI its own', () => {
  for (const id of ['new-claude-session', 'new-codex-session', 'new-opencode-session', 'new-terminal', 'new', 'new-menu'] as const) run(id);
  expect(callsOf(world.startCli)).toEqual([['claude'], ['codex'], ['opencode']]);
  for (const made of [world.newTerminal, world.newHere, world.openNewMenu]) expect(made).toHaveBeenCalledTimes(1);
});

test("a project's tab: its button when the page is on screen, else the project opens on it", () => {
  world.place = { kind: 'project', project: PROJECT, tab: 'overview' };
  const clicked = vi.fn();
  page(made('button', { className: 'ws-tab', onclick: clicked }, { tab: 'git' }));
  run('project-git');
  expect(clicked).toHaveBeenCalledTimes(1);
  expect(world.selectProject).not.toHaveBeenCalled();
  page();
  run('project-plan');
  expect(world.selectProject).toHaveBeenLastCalledWith('p1', { tab: 'plan' });
  // The Sessions tab is not one a project opens on: the page first, then its button.
  world.selectProject.mockImplementation(() => {
    page(made('button', { className: 'ws-tab', onclick: clicked }, { tab: 'session' }));
  });
  run('project-sessions');
  expect(world.selectProject).toHaveBeenLastCalledWith('p1', {});
  expect(clicked).toHaveBeenCalledTimes(2);
  // A project's own window has no other page to open it on.
  setProjectWindowInfo({ projectId: 'p1' });
  page();
  world.selectProject.mockReset();
  run('project-todos');
  expect(world.selectProject).not.toHaveBeenCalled();
});

test('Edit overview: the project comes on its Overview, which is asked to open for editing', () => {
  world.place = { kind: 'project', project: PROJECT, tab: 'git' };
  run('edit-overview');
  expect(world.selectProject).toHaveBeenLastCalledWith('p1', { tab: 'overview' });
  expect(callsOf(askEdit)).toEqual([['p1']]);
  // The page on screen moves to it with its tab.
  const clicked = vi.fn();
  page(made('button', { className: 'ws-tab', onclick: clicked }, { tab: 'overview' }));
  run('edit-overview');
  expect(clicked).toHaveBeenCalledTimes(1);
  expect(askEdit).toHaveBeenCalledTimes(2);
  world.place = { kind: 'projects' };
  run('edit-overview');
  expect(askEdit).toHaveBeenCalledTimes(2);
});

test("a project's tab in a window of its own: the button of its strip, and nothing for a tab it has no button for", () => {
  world.place = { kind: 'project', project: PROJECT, tab: 'files' };
  setProjectWindowInfo({ projectId: 'p1', tab: 'files' });
  const clicked = vi.fn();
  page(made('button', { className: 'ws-window-tab-btn', onclick: clicked }, { windowTab: 'git' }));
  expect(RUN['project-git']?.()).toBe(true);
  expect(clicked).toHaveBeenCalledOnce();
  expect(RUN['project-sessions']?.()).toBe(false);
  expect(world.selectProject).not.toHaveBeenCalled();
});

test('Edit overview in the window of another tab: the window of the Overview does it when there is one, else this one moves to it', async () => {
  world.place = { kind: 'project', project: PROJECT, tab: 'git' };
  setProjectWindowInfo({ projectId: 'p1', tab: 'git' });
  const clicked = vi.fn();
  page(made('button', { className: 'ws-window-tab-btn', onclick: clicked }, { windowTab: 'overview' }));
  api.askTabWindow.mockResolvedValue(true);
  run('edit-overview');
  await vi.waitFor(() => {
    expect(callsOf(api.askTabWindow)).toEqual([['overview', { op: 'edit-overview' }, []]]);
  });
  await Promise.resolve();
  expect(clicked).not.toHaveBeenCalled();
  expect(askEdit).not.toHaveBeenCalled();
  api.askTabWindow.mockResolvedValue(false);
  run('edit-overview');
  await vi.waitFor(() => {
    expect(callsOf(askEdit)).toEqual([['p1']]);
  });
  expect(clicked).toHaveBeenCalledTimes(1);
  page();
  run('edit-overview');
  await vi.waitFor(() => {
    expect(askEdit).toHaveBeenCalledTimes(2);
  });
  expect(world.selectProject).not.toHaveBeenCalled();
});

test("the app: the sidebar, its tabs and its pages are their buttons'", () => {
  const ids = ['sidebar-collapse-btn', 'sidebar-expand-btn', 'sidebar-detach-btn', 'notifications-btn', 'task-manager-tab', 'global-settings-btn'];
  const clicked: string[] = [];
  const says = (name: string) => ({
    onclick: () => {
      clicked.push(name);
    },
  });
  page(made('div', { id: 'sidebar' }), ...ids.map((id) => made('button', { id, ...says(id) })), ...['sessions', 'projects', 'plans', 'memory', 'stats'].map((tab) => made('button', { className: 'sidebar-tab', ...says(tab) }, { tab })));
  for (const id of ['toggle-sidebar', 'detach-sidebar', 'tab-sessions', 'tab-projects', 'tab-plans', 'tab-files', 'tab-stats', 'notifications', 'task-manager', 'settings'] as const) run(id);
  byId('sidebar').className = 'collapsed';
  run('toggle-sidebar');
  expect(clicked).toEqual(['sidebar-collapse-btn', 'sidebar-detach-btn', 'sessions', 'projects', 'plans', 'memory', 'stats', 'notifications-btn', 'task-manager-tab', 'global-settings-btn', 'sidebar-expand-btn']);
  run('back');
  expect(world.goBack).toHaveBeenCalledTimes(1);
  world.nav = false;
  run('back');
  expect(run('new-project')).toEqual(['showNewProjectDialog']);

  // The other windows have no sidebar.
  for (const set of [
    () => setProjectWindowInfo({}),
    () => {
      setProjectWindowInfo(null);
      setSessionWindowInfo({ sessionId: 's1' });
    },
  ]) {
    set();
    run('tab-plans');
    expect(run('new-project')).toEqual([]);
  }
  expect(clicked).toHaveLength(11);
});

test('Show or hide the sidebar does nothing to one in a window of its own: it is all that window has', () => {
  const collapse = vi.fn();
  page(made('button', { id: 'sidebar-collapse-btn', onclick: collapse }));
  const other = document.implementation.createHTMLDocument();
  other.body.append(made('div', { id: 'sidebar' }));
  world.detached = other;
  expect(RUN['toggle-sidebar']?.()).toBe(false);
  world.detached = null;
  expect(RUN['toggle-sidebar']?.()).toBe(true);
  expect(collapse).toHaveBeenCalledOnce();
});

test('Search goes to the field on screen, in a sidebar that is shown for it', () => {
  const expand = vi.fn();
  const own = made('input', { className: 'ovp-search-input' });
  const shared = made('input', { id: 'search-input', hidden: true });
  page(made('div', { id: 'sidebar', className: 'collapsed' }), own, shared, made('button', { id: 'sidebar-expand-btn', onclick: expand }));
  run('search');
  expect(expand).toHaveBeenCalledTimes(1);
  expect(document.activeElement).toBe(own);
  byId('sidebar').className = '';
  own.hidden = true;
  shared.hidden = false;
  run('search');
  expect(document.activeElement).toBe(shared);
  expect(expand).toHaveBeenCalledTimes(1);
  expect(api.focusSidebarWindow).not.toHaveBeenCalled();
  // In the detached sidebar, its window comes forward for it.
  const sidebar = document.implementation.createHTMLDocument();
  sidebar.body.append(shared);
  world.detached = sidebar;
  run('search');
  expect(api.focusSidebarWindow).toHaveBeenCalledTimes(1);
  world.detached = null;
  page(shared);
  shared.hidden = true;
  run('search');
});

test("the keys run the command; held down, or over a dialog, they do nothing but stay the app's", () => {
  installShortcuts();
  expect(press({ key: 'n', code: 'KeyN', metaKey: true }), "not before the sidebar's bridge can be there").toBe(false);
  document.dispatchEvent(new Event('DOMContentLoaded'));
  expect(press({ key: 'n', code: 'KeyN', metaKey: true })).toBe(true);
  expect(world.newHere).toHaveBeenCalledTimes(1);
  expect(press({ key: 'n', code: 'KeyN', metaKey: true, repeat: true })).toBe(true);
  for (const name of ['add-project-overlay np-overlay', 'new-session-overlay']) {
    page(made('div', { className: name }));
    expect(press({ key: 'j', code: 'KeyJ', metaKey: true, shiftKey: true })).toBe(true);
  }
  expect(world.newHere).toHaveBeenCalledTimes(1);
  expect(world.openNewMenu).not.toHaveBeenCalled();
  page();
  // Another listener's command, and no command at all.
  expect(press({ key: 'k', code: 'KeyK', metaKey: true, shiftKey: true })).toBe(false);
  expect(press({ key: 'n', code: 'KeyN' })).toBe(false);
});

test('Cmd+Shift+P opens the command palette, and does nothing over one that is open', () => {
  start();
  expect(press({ key: 'P', code: 'KeyP', metaKey: true, shiftKey: true })).toBe(true);
  expect(world.openPalette).toHaveBeenCalledOnce();
  page(made('div', { className: 'quick-open-overlay' }));
  press({ key: 'P', code: 'KeyP', metaKey: true, shiftKey: true });
  expect(world.openPalette).toHaveBeenCalledOnce();
});

test('Cmd+Shift+D dictates for as long as it is held, in a dialog too', () => {
  start();
  page(made('div', { className: 'new-session-overlay' }));
  expect(press({ key: 'D', code: 'KeyD', metaKey: true, shiftKey: true })).toBe(true);
  expect(press({ key: 'D', code: 'KeyD', metaKey: true, shiftKey: true, repeat: true })).toBe(true);
  expect(hold).toHaveBeenCalledOnce();
  expect(hold).toHaveBeenCalledWith(expect.objectContaining({ code: 'KeyD' }));
});

test('the main process is told the folder the user is in', () => {
  start();
  world.folder = '/work/app';
  asked(7);
  expect(api.answerPlaceFolder).toHaveBeenCalledWith(7, '/work/app', { view: 'session', sessionId: 's1' });
});

test('a command the main process asks for is answered with whether it was done', async () => {
  start();
  world.runAsked.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
  const command = { kind: 'command', id: 'settings' };
  commandAsked(3, command);
  await vi.waitFor(() => {
    expect(api.answerAppCommand).toHaveBeenLastCalledWith(3, true);
  });
  expect(world.runAsked).toHaveBeenLastCalledWith(command);
  commandAsked(4, command);
  await vi.waitFor(() => {
    expect(api.answerAppCommand).toHaveBeenLastCalledWith(4, false);
  });
});

test('New agent brings out a hidden sidebar first, and does nothing where there is no Agents tab', () => {
  const expand = vi.fn();
  page(made('div', { id: 'sidebar', className: 'collapsed' }), made('button', { id: 'sidebar-expand-btn', onclick: expand }));
  expect(RUN['new-agent']?.()).toBe(false);
  expect(expand).toHaveBeenCalledTimes(1);
  page(made('button', { className: 'agp-new-agent' }));
  expect(RUN['new-agent']?.()).toBe(false);
});
