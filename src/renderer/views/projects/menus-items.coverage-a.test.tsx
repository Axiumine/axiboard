// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The new session menu, Attach folder, Stop all and the project's menu (menus-items.ts), over a stand-in for what the
// list reads from the page. Each row is clicked, and what it asks of the page is checked.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { Mock } from 'vitest';

vi.mock('../claude-account/ClaudeDirPicker', () => ({ openNewAccountDialog: vi.fn(), openProjectAccountPicker: vi.fn() }));
vi.mock('../agent-profiles/agents-page', () => ({ openAgentPage: vi.fn() }));
vi.mock('./menus-ask', () => ({ askRepoMode: vi.fn() }));
vi.mock('../sessions-tab/sessions-tab', () => ({ stopProjectSessions: vi.fn() }));
vi.mock('../../ui/overlay-target', () => ({ alertOnTarget: vi.fn(), confirmOnTarget: vi.fn(() => true) }));

import { openAgentPage } from '../agent-profiles/agents-page';
import { agentsData } from '../agent-profiles/agents-view-state';
import { claudeAccounts } from '../../state/claude-accounts';
import { otherClis } from '../../state/other-clis';
import type { MenuItem } from '../../ui/menu-model';
import { openNewAccountDialog, openProjectAccountPicker } from '../claude-account/ClaudeDirPicker';
import { setListEnv, setStandIns } from './list-env';
import type { ListEnv } from './list-env';
import { askRepoMode } from './menus-ask';
import { stopProjectSessions } from '../sessions-tab/sessions-tab';
import { attachFolderAsk, lastAttachedFolder, newSessionItems, projectMenuItems, projectTabMenuItem, showNewSessionMenu, stopAllMenuItems, terminalLaunchItems } from './menus-items';
import type { PProject, PTrack } from './types';
import { agentRow } from '../../../../testing/agent-page-kit';
import { partly, unchecked } from '../../../../testing/stand-in';
import { callsOf } from '../../../../testing/must';
import { wireProjects } from '../../app/wire/projects';

wireProjects();

const project = (extra: Record<string, unknown> = {}): PProject => partly<PProject>({ id: 'p1', name: 'Shop', root: '/demo/shop', tracks: [], folders: [], ...extra });
const target = { projectId: 'p1', projectPath: '/demo/shop' };

/** The stand-in's mocks by name. */
type Mocks = (name: string) => Mock;

/** A stand-in environment: every name answers with a mock (`m`), `values` give the ones a test needs to answer. */
function makeEnv(values: Record<string, unknown> = {}): { env: ListEnv; m: Mocks } {
  const made = new Map<string, unknown>(
    Object.entries({
      launchTargetFor: vi.fn(() => target),
      resolveDefaultSessionOptions: vi.fn(() => Promise.resolve({})),
      snoozeMenuItems: vi.fn(() => [{ label: 'Snooze' }]),
      starIconSvg: vi.fn(() => '<svg></svg>'),
      PROJECT_WINDOW_TAB_LABELS: { files: 'Files', git: 'Git', settings: 'Settings' },
      ...values,
    }),
  );
  const get = (name: string | symbol): unknown => {
    if (typeof name !== 'string') return undefined;
    if (!made.has(name)) {
      made.set(name, vi.fn());
    }
    return made.get(name);
  };
  return { env: new Proxy<ListEnv>(partly<ListEnv>({}), { get: (_t, name) => get(name) }), m: (name) => unchecked<Mock>(get(name)) };
}

/** Calls every handler of the rows, their submenus and their side buttons; answers how many it called. */
function clickAll(items: ReadonlyArray<MenuItem | { sep?: boolean; head?: string }>): number {
  let count = 0;
  for (const item of unchecked<MenuItem[]>(items)) {
    if (typeof item.onClick === 'function') {
      item.onClick();
      count++;
    }
    if (item.side && typeof item.side.onClick === 'function') {
      item.side.onClick();
      count++;
    }
    if (Array.isArray(item.submenu)) count += clickAll(unchecked<MenuItem[]>(item.submenu));
  }
  return count;
}

/** The item at `index`, which the test knows is there. */
const at = (items: readonly MenuItem[], index: number): MenuItem => {
  const item = items.at(index);
  if (!item) throw new Error(`no item at ${index}`);
  return item;
};

const labels = (items: ReadonlyArray<unknown>): string[] => unchecked<MenuItem[]>(items).map((item) => item.label ?? unchecked<{ head?: string }>(item).head ?? '---');

let m: Mocks;
let restore: ListEnv;
const api = { getEffectiveSettings: vi.fn<(path: string) => Promise<unknown>>(), getSetting: vi.fn<(key: string) => Promise<unknown>>(), openPath: vi.fn(), browseFolders: vi.fn<() => Promise<unknown>>(), getFolderGitStatus: vi.fn<(path: string) => Promise<unknown>>() };

beforeEach(() => {
  claudeAccounts.set([]);
  const made = makeEnv();
  m = made.m;
  restore = setListEnv(made.env);
  window.api = unchecked<typeof window.api>(api);
  api.getEffectiveSettings.mockResolvedValue({ permissionMode: 'plan', codexSandbox: 'danger-full-access', codexApproval: 'never' });
  api.getSetting.mockResolvedValue({ permissionMode: 'plan' });
});

afterEach(() => {
  setListEnv(restore);
  setStandIns(null);
  vi.clearAllMocks();
});

describe('the new session menu with agents', () => {
  afterEach(() => {
    agentsData.set({ status: 'ready', rows: [], error: '' });
  });

  test('the agents come first, the default of the track ahead, and a row opens the dialog with its agent', async () => {
    const getAgentDefaults = vi.fn(() => Promise.resolve({ project: 'a1', tracks: { t1: 'a2' } }));
    window.api = unchecked<typeof window.api>({ ...api, getAgentDefaults });
    agentsData.set({ status: 'ready', rows: [agentRow(), agentRow({ id: 'a2', name: 'Writer' })], error: '' });
    const track = partly<PTrack>({ id: 't1' });
    newSessionItems(project(), track);
    expect(getAgentDefaults).toHaveBeenCalledWith('p1');
    await new Promise((resolve) => setTimeout(resolve, 0));
    const items = newSessionItems(project(), track);
    expect(labels(items).slice(0, 6)).toEqual(['With an agent', 'Writer', agentRow().name, 'From the catalog…', '---', 'Claude']);
    at(items, 1).onClick?.();
    expect(m('showNewSessionDialog')).toHaveBeenCalledWith(target, agentRow().cli, { agentId: 'a2' });
    expect(getAgentDefaults).toHaveBeenCalledTimes(1);
    at(items, 3).onClick?.();
    expect(openAgentPage).toHaveBeenCalledWith('catalog:');
  });
});

describe('the new session menu', () => {
  test('one account: a row for each CLI that starts it, the terminals, the configure rows', async () => {
    const items = newSessionItems(project(), null);
    expect(labels(items)).toEqual(['Claude', 'Codex', 'OpenCode', 'Terminal', '---', 'Claude, configure…', 'Codex, configure…', 'OpenCode, configure…']);
    await at(items, 0).onClick?.();
    expect(m('resolveDefaultSessionOptions')).toHaveBeenCalledWith(target);
    expect(m('launchNewSession')).toHaveBeenCalledWith(target, { runtime: 'claude' });
    await at(items, 3).onClick?.();
    expect(m('launchTerminalSession')).toHaveBeenCalledWith({ ...target, projectPath: '/demo/shop' });
    at(items, 5).onClick?.();
    expect(m('showNewSessionDialog')).toHaveBeenCalledWith(target, 'claude');
  });

  test('each CLI the user added comes before the terminals, says that Axiboard only starts it, and is opened by its id and name', async () => {
    otherClis.set([{ id: 'mine', name: 'Mine', command: 'mine --fast' }]);
    const items = newSessionItems(project(), null);
    otherClis.set([]);
    expect(labels(items).slice(0, 5)).toEqual(['Claude', 'Codex', 'OpenCode', 'Mine', 'Terminal']);
    expect(at(items, 3).hint).toBe('Start only');
    await at(items, 3).onClick?.();
    expect(m('launchTerminalSession')).toHaveBeenCalledWith({ ...target, otherCli: { id: 'mine', name: 'Mine' } });
  });

  test("several accounts: the project's own first, then each other, then a new one", async () => {
    claudeAccounts.set(
      unchecked([
        { id: 'a', label: '~/.claude' },
        { id: 'b', label: '~/.claude-work' },
      ]),
    );
    const items = newSessionItems(project({ claudeConfigDir: 'a' }), null);
    expect(labels(items).slice(0, 4)).toEqual(['Claude', 'Claude', 'Claude, new account…', 'Codex']);
    expect(items[0]?.hint).toBe('~/.claude');
    expect(items[1]?.hint).toBe('~/.claude-work');
    items[0]?.onClick?.();
    await vi.waitFor(() => {
      expect(m('launchNewSession')).toHaveBeenCalledWith(target, { runtime: 'claude' });
    });
    items[1]?.onClick?.();
    await vi.waitFor(() => {
      expect(m('launchNewSession')).toHaveBeenLastCalledWith(target, { runtime: 'claude', claudeConfigDir: 'b' });
    });
    items[2]?.onClick?.();
    expect(openNewAccountDialog).toHaveBeenCalledTimes(1);
  });

  test('each CLI says the permissions it starts with, under each account too; the form of one and a terminal say none', async () => {
    const said = async (items: readonly MenuItem[]) => Promise.all(items.map(async (item) => item.hintLater?.()));
    const items = newSessionItems(project(), null);
    expect(api.getEffectiveSettings).not.toHaveBeenCalled();
    expect(await said(items)).toEqual(['Plan Mode · this folder', 'Full Access, Never', '', undefined, undefined, undefined, undefined, undefined]);
    expect(api.getEffectiveSettings).toHaveBeenCalledExactlyOnceWith('/demo/shop');
    expect(api.getSetting).toHaveBeenCalledExactlyOnceWith('project:/demo/shop');
    claudeAccounts.set(
      unchecked([
        { id: 'a', label: '~/.claude' },
        { id: 'b', label: '~/.claude-work' },
      ]),
    );
    expect((await said(newSessionItems(project({ claudeConfigDir: 'a' }), null))).slice(0, 3)).toEqual(['Plan Mode · this folder', 'Plan Mode · this folder', undefined]);
  });

  test("several accounts, none of them the project's own: the first row says automatic", () => {
    claudeAccounts.set(
      unchecked([
        { id: 'a', label: 'A' },
        { id: 'b', label: 'B' },
      ]),
    );
    const items = newSessionItems(project(), null);
    expect(items[0]?.hint).toBe('automatic');
    expect(items[1]?.hint).toBe('A');
    expect(items[2]?.hint).toBe('B');
  });

  test("terminalLaunchItems has a row for each folder, the project's own with no hint", () => {
    const items = terminalLaunchItems(project({ folders: [{ path: '/demo/docs' }] }), unchecked(target));
    expect(items.map((item) => item.hint)).toEqual(['', 'in demo/docs']);
  });

  test('the menu of a project offers its open tracks, each with the same rows', () => {
    const open = partly<PTrack>({ id: 't1', name: 'Build', status: 'active' });
    const done = partly<PTrack>({ id: 't2', name: 'Old', status: 'done' });
    showNewSessionMenu(project({ tracks: [open, done] }), null, null);
    const shown = unchecked<[MenuItem[], { anchor: unknown }]>(callsOf(m('showContextMenu'))[0]);
    const names = labels(shown[0]);
    expect(names.slice(-3)).toEqual(['---', 'In a track', 'Build']);
    expect(names).not.toContain('Old');
    expect(shown[1]).toEqual({ anchor: null });

    m('showContextMenu').mockClear();
    showNewSessionMenu(project({ tracks: undefined }), null, document.body);
    const plain = unchecked<[MenuItem[], { anchor: unknown }]>(callsOf(m('showContextMenu'))[0]);
    expect(labels(plain[0])).not.toContain('In a track');
    expect(plain[1]).toEqual({ anchor: document.body });
  });
});

describe('attaching a folder', () => {
  test('the folder attached last, as it was picked', () => {
    expect(lastAttachedFolder(project())).toBeNull();
    expect(lastAttachedFolder(project({ folders: [{ path: '/demo/a' }, { path: '/demo/wt', sourcePath: '/demo/repo' }] }))).toBe('/demo/repo');
    expect(lastAttachedFolder(project({ folders: [{ path: '/demo/a' }] }))).toBe('/demo/a');
    expect(lastAttachedFolder(project({ folders: [{ path: '' }] }))).toBeNull();
  });

  test('cancelling the picker attaches nothing', async () => {
    api.browseFolders.mockResolvedValue(null);
    await attachFolderAsk(project());
    api.browseFolders.mockResolvedValue([]);
    await attachFolderAsk(project());
    expect(m('attachFolderFlow')).not.toHaveBeenCalled();
  });

  test('plain folders attach as they are, with no question', async () => {
    api.browseFolders.mockResolvedValue(['/demo/a', '/demo/b']);
    api.getFolderGitStatus.mockResolvedValueOnce({ git: false }).mockRejectedValueOnce(new Error('gone'));
    const p = project();
    await attachFolderAsk(p);
    expect(askRepoMode).not.toHaveBeenCalled();
    expect(m('attachFolderFlow')).toHaveBeenNthCalledWith(1, p, 'in-place', '/demo/a');
    expect(m('attachFolderFlow')).toHaveBeenNthCalledWith(2, p, 'in-place', '/demo/b');
  });

  test('repositories are asked about once; the answer goes to them, the plain folders stay in place', async () => {
    api.browseFolders.mockResolvedValue(['/demo/repo', '/demo/plain']);
    api.getFolderGitStatus.mockImplementation((path: string) => Promise.resolve(path === '/demo/repo' ? { git: true, branch: 'main' } : { git: false }));
    vi.mocked(askRepoMode).mockResolvedValue('worktree');
    const p = project();
    await attachFolderAsk(p);
    expect(askRepoMode).toHaveBeenCalledWith(['/demo/repo'], { git: true, branch: 'main' });
    expect(m('attachFolderFlow')).toHaveBeenNthCalledWith(1, p, 'worktree', '/demo/repo');
    expect(m('attachFolderFlow')).toHaveBeenNthCalledWith(2, p, 'in-place', '/demo/plain');
  });

  test('cancelling the question attaches nothing', async () => {
    api.browseFolders.mockResolvedValue(['/demo/repo']);
    api.getFolderGitStatus.mockResolvedValue({ git: true });
    vi.mocked(askRepoMode).mockResolvedValue(null);
    await attachFolderAsk(project());
    expect(m('attachFolderFlow')).not.toHaveBeenCalled();
  });
});

describe('Stop all', () => {
  const running = (sessions: number, tasks: number, busy?: number): unknown => ({ sessions: new Array<number>(sessions).fill(0), tasks: new Array<number>(tasks).fill(0), busy: busy === undefined ? undefined : new Array<number>(busy).fill(0) });

  test('nothing running, no row', () => {
    m('anyRunningWork').mockReturnValue(false);
    expect(stopAllMenuItems(project())).toEqual([]);
  });

  test('with no task, "Stop all sessions" alone, which asks as before', () => {
    m('anyRunningWork').mockReturnValue(true);
    m('runningWorkInProject').mockReturnValue(running(2, 0, 1));
    const p = project();
    const items = stopAllMenuItems(p);
    expect(labels(items)).toEqual(['Stop all sessions']);
    expect(items[0]?.hint).toBe('2 sessions');
    items[0]?.onClick?.();
    expect(stopProjectSessions).toHaveBeenCalledWith(p);
  });

  test('with a task too, "Stop all" says both and stops both', () => {
    m('anyRunningWork').mockReturnValue(true);
    m('runningWorkInProject').mockReturnValue(running(2, 1, 3));
    const p = project();
    const items = stopAllMenuItems(p);
    expect(labels(items)).toEqual(['Stop all sessions', 'Stop all']);
    expect(items[1]?.hint).toBe('2 sessions, 1 task, 3 working');
    items[1]?.onClick?.();
    expect(m('stopAllInProject')).toHaveBeenCalledWith(p);
  });

  test('tasks alone and busy alone keep "Stop all"', () => {
    m('anyRunningWork').mockReturnValue(true);
    m('runningWorkInProject').mockReturnValue(running(0, 2));
    expect(labels(stopAllMenuItems(project()))).toEqual(['Stop all']);
    expect(stopAllMenuItems(project())[0]?.hint).toBe('2 tasks');
    m('runningWorkInProject').mockReturnValue(running(0, 0, 2));
    expect(stopAllMenuItems(project())[0]?.hint).toBe('2 working');
  });

  test('one session alone, nothing busy', () => {
    m('anyRunningWork').mockReturnValue(true);
    m('runningWorkInProject').mockReturnValue(running(1, 0, 0));
    expect(stopAllMenuItems(project())[0]?.hint).toBe('1 session');
  });
});

describe("the project's menu", () => {
  let selectProject: Mock;
  let toggleProjectStar: Mock;

  beforeEach(() => {
    selectProject = vi.fn();
    toggleProjectStar = vi.fn();
    const stands: Record<string, Mock> = { selectProject, toggleProjectStar };
    setStandIns((name) => stands[name]);
    m('anyRunningWork').mockReturnValue(false);
  });

  test("a tab row opens the tab on the project's page, its side button in a window of its own", () => {
    const p = project();
    const row = projectTabMenuItem(p, 'files', '<svg></svg>');
    expect(row.label).toBe('Files');
    expect(row.side?.title).toBe('Open Files in a window of its own');
    row.onClick?.();
    expect(selectProject).toHaveBeenCalledWith('p1', { tab: 'files' });
    row.side?.onClick?.();
    expect(m('openProjectTabWindow')).toHaveBeenCalledWith(p, 'files');
  });

  test('every row of a started project, from the sidebar, asks the page for what it says', () => {
    const p = project({ starred: true, claudeConfigDir: '/demo/.claude-work' });
    const items = projectMenuItems(p);
    expect(labels(items)).toContain('Open overview');
    expect(labels(items)).toContain('Unstar project');
    expect(labels(items)).toContain('Mark as done');
    expect(items.find((item) => item.label === 'Claude account…')?.hint).toBe('/demo/.claude-work');
    clickAll(items);
    expect(selectProject).toHaveBeenCalledWith('p1', { tab: 'overview' });
    expect(toggleProjectStar).toHaveBeenCalledWith(p);
    expect(m('promptNewTrack')).toHaveBeenCalledWith(p);
    expect(m('showSquadDialog')).toHaveBeenCalledWith(p);
    expect(m('openProjectNote')).toHaveBeenCalledWith(p);
    expect(m('renameProjectFlow')).toHaveBeenCalledWith(p);
    expect(m('attachFolderFlow')).not.toHaveBeenCalled();
    expect(openProjectAccountPicker).toHaveBeenCalledWith(p);
    expect(m('showScheduleDialog')).toHaveBeenCalledWith({ projectId: 'p1', trackId: null, project: p });
    expect(api.openPath).toHaveBeenCalledWith('/demo/shop');
    expect(m('toggleProjectDone')).toHaveBeenCalledWith(p);
    expect(m('removeProjectFlow')).toHaveBeenCalledWith(p);
  });

  test('a done project on its own page: no Open overview, Reopen, Star, and no account hint', () => {
    const items = projectMenuItems(project({ status: 'done' }), { fromPage: true });
    expect(labels(items)).not.toContain('Open overview');
    expect(labels(items)).toContain('Reopen project');
    expect(labels(items)).toContain('Star project');
    expect(items.find((item) => item.label === 'Claude account…')?.hint).toBe('');
  });

  test('Stop all sessions comes in when sessions run', () => {
    m('anyRunningWork').mockReturnValue(true);
    m('runningWorkInProject').mockReturnValue({ sessions: [1], tasks: [], busy: undefined });
    expect(labels(projectMenuItems(project()))).toContain('Stop all sessions');
  });
});
