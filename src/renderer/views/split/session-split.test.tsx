// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Split, a new session beside this one: what a session was launched with (sessionLaunchSpecs.v1), the kinds a
// split can start (like the session, another CLI, a terminal in the session's folder or in another folder of its
// project, a CLI's form) and the menus that list them. The launchers, the dialog and the tile view are stubs.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

interface Form {
  overrides: unknown;
  onStart(chosen: unknown): Promise<unknown>;
}
type Project = { root: string; folders?: { path: string }[] };

const mocks = vi.hoisted(() => ({
  launchNew: vi.fn<(project: unknown, options: unknown, behavior: unknown) => Promise<string | null | undefined>>(),
  showDialog: vi.fn<(project: unknown, runtime: string, form: Form) => Promise<void>>(),
  launchTerminal: vi.fn<(project: unknown, behavior: unknown) => Promise<string>>(),
  resolveDefaults: vi.fn<(project: unknown) => Promise<Record<string, unknown>>>(),
  projectForSession: vi.fn<(session: unknown) => { project: Project } | null>(),
  placeTileSplit: vi.fn<(targetId: string, newId: string, options: unknown) => boolean>(),
  layouts: vi.fn((): unknown[] => []),
  windowItems: vi.fn((): unknown[] => []),
  overviewOpen: vi.fn((): boolean => false),
  keepInSearch: vi.fn<(id: string) => void>(),
  refreshOverview: vi.fn<() => void>(),
}));

vi.mock('../../app/shell/open-session', () => ({ launchNewSession: mocks.launchNew }));
vi.mock('../dialogs/dialogs', () => ({ showNewSessionDialog: mocks.showDialog }));
vi.mock('../dialogs/session-launch', () => ({ launchTerminalSession: mocks.launchTerminal, resolveDefaultSessionOptions: mocks.resolveDefaults }));
vi.mock('../projects/helpers-island', () => ({ projectHelpers: () => ({ projectForSession: mocks.projectForSession }) }));
vi.mock('../session-window/host', () => ({ sessionWindowMenuItems: mocks.windowItems }));
vi.mock('../overview/overview', () => ({ isSessionOverviewOpen: mocks.overviewOpen, scheduleOverviewRefresh: mocks.refreshOverview }));
vi.mock('../overview/panel', () => ({ keepInOverviewSearch: mocks.keepInSearch }));
vi.mock('../tiles/tile-view', () => ({
  TILE_ICONS: { split: (size: number) => `split:${size}`, splitRight: (size: number) => `right:${size}`, splitDown: (size: number) => `down:${size}` },
  placeTileSplit: mocks.placeTileSplit,
  tileState: { scope: 'main' },
  tileStore: () => ({ all: mocks.layouts }),
}));

import { openSessions, sessionMap } from '../../app/shell/state';
import { setProjectWindowInfo } from '../../app/shell/window-mode';
import * as split from './session-split';
import type { SplitKind, SplitMenuItem, SplitSourceSession } from './session-split';
import type { TerminalEntry } from '../../terminal/terminal-manager';
import { must } from '../../../../testing/must';
import { partly } from '../../../../testing/stand-in';

const APP = '/demo/app';
const DEFAULTS = { model: 'sonnet', projectId: 'p0', trackId: 't0' };
const KEY = 'sessionLaunchSpecs.v1';

/** What `localStorage` holds, parsed. */
const stored = (): Record<string, split.LaunchSpec> => (JSON.parse(localStorage.getItem(KEY) ?? 'null') as { specs: Record<string, split.LaunchSpec> }).specs;
const keep = (id: string, session: Partial<SplitSourceSession> = {}): SplitSourceSession => {
  const made = { sessionId: id, projectPath: APP, projectId: 'p', trackId: 't', runtime: 'codex', ...session };
  sessionMap().set(id, made);
  return made;
};
/** The menu item with the label, or a failing test that names it. */
function itemOf(items: SplitMenuItem[], label: string, nth = 0): SplitMenuItem {
  const found = items.filter((item) => item.label === label).at(nth);
  if (!found) throw new Error(`No item "${label}"`);
  return found;
}
const clickOf = (item: SplitMenuItem): (() => unknown) => {
  if (!item.onClick) throw new Error(`"${String(item.label)}" has no click`);
  return item.onClick;
};

beforeEach(() => {
  localStorage.clear();
  sessionMap().clear();
  openSessions.clear();
  setProjectWindowInfo(null);
  for (const mock of Object.values(mocks)) mock.mockReset();
  mocks.windowItems.mockReturnValue([]);
  mocks.resolveDefaults.mockResolvedValue({ ...DEFAULTS });
  mocks.launchNew.mockResolvedValue('NEW');
  mocks.launchTerminal.mockResolvedValue('T2');
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('what a session was launched with', () => {
  test('launchSpecTarget keeps the folder, project and track and nothing else', () => {
    expect(split.launchSpecTarget({ projectPath: APP, projectId: 'p', trackId: 't', extra: 1 })).toEqual({ projectPath: APP, projectId: 'p', trackId: 't' });
    expect(split.launchSpecTarget({ projectPath: 4, projectId: '', trackId: 0 })).toEqual({ projectPath: '', projectId: null, trackId: null });
    expect(split.launchSpecTarget(null)).toEqual({ projectPath: '', projectId: null, trackId: null });
  });

  test('cleanLaunchSpec drops the options of one launch only, and reads anything else as none', () => {
    const options = { model: 'x', worktree: true, worktreeName: 'w', forkFrom: 'S', resumeExisting: true, initialPrompt: 'go', planItem: {}, launch: {} };
    expect(split.cleanLaunchSpec(options)).toEqual({ model: 'x' });
    expect(options.worktree).toBe(true);
    expect([split.cleanLaunchSpec('text'), split.cleanLaunchSpec([1]), split.cleanLaunchSpec(null)]).toEqual([{}, {}, {}]);
  });

  test('unreadable or invalid storage reads as none, and a valid one is read entry by entry', () => {
    expect(split.readLaunchSpecs()).toEqual({});
    for (const text of ['{broken', 'null', '[]', '{"specs":null}', '{"specs":[1]}']) {
      localStorage.setItem(KEY, text);
      expect(split.readLaunchSpecs()).toEqual({});
    }
    localStorage.setItem(
      KEY,
      JSON.stringify({
        v: 1,
        specs: {
          good: { project: { projectPath: APP, projectId: 'p' }, options: { model: 'x' }, savedAt: '7' },
          lost: { project: null, options: { model: 'y' }, savedAt: 'soon' },
          noOptions: { project: {}, savedAt: 1 },
          text: 'no',
        },
      }),
    );
    expect(split.readLaunchSpecs()).toEqual({
      good: { project: { projectPath: APP, projectId: 'p', trackId: null }, options: { model: 'x' }, savedAt: 7 },
      lost: { project: { projectPath: '', projectId: null, trackId: null }, options: { model: 'y' }, savedAt: 0 },
    });
  });

  test('a storage that refuses to write loses the spec without an error', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });
    expect(() => {
      split.rememberLaunchSpec('S1', {}, {});
    }).not.toThrow();
    expect(split.readLaunchSpecs()).toEqual({});
  });

  test('rememberLaunchSpec stores the launch without the one-off options, and keeps the newest 200', () => {
    let clock = 0;
    vi.spyOn(Date, 'now').mockImplementation(() => ++clock);
    split.rememberLaunchSpec('', {}, {});
    split.rememberLaunchSpec(7, {}, {});
    expect(localStorage.getItem(KEY)).toBeNull();
    split.rememberLaunchSpec('S1', { projectPath: APP, projectId: 'p' }, { model: 'x', worktree: true });
    expect(stored().S1).toEqual({ project: { projectPath: APP, projectId: 'p', trackId: null }, options: { model: 'x' }, savedAt: 1 });
    for (let n = 0; n < 205; n++) split.rememberLaunchSpec(`N${n}`, {}, {});
    const ids = Object.keys(stored());
    expect(ids).toHaveLength(split.SESSION_LAUNCH_SPECS_MAX);
    expect(ids).not.toContain('S1');
    expect(ids).toContain('N204');
  });

  test('a session that changed id keeps what it was launched with, and nothing else moves', () => {
    split.rememberLaunchSpec('old', { projectPath: APP }, { model: 'x' });
    for (const [from, to] of [
      [1, 'new'],
      ['old', 2],
      ['', 'new'],
      ['old', ''],
      ['old', 'old'],
      ['gone', 'new'],
    ] as const)
      split.rekeyLaunchSpec(from, to);
    expect(Object.keys(stored())).toEqual(['old']);
    split.rekeyLaunchSpec('old', 'new');
    expect(Object.keys(stored())).toEqual(['new']);
    expect(Object.values(stored()).at(0)?.options).toEqual({ model: 'x' });
  });
});

describe('where a split runs and what it launches', () => {
  test('splitSpecFor uses what the session was launched with, or the folder defaults and its CLI', async () => {
    split.rememberLaunchSpec('S1', { projectPath: APP, projectId: 'p', trackId: 't' }, { model: 'opus', runtime: 'codex', projectId: 'old', trackId: 'old', worktree: true });
    const remembered = await split.splitSpecFor({ sessionId: 'S1', projectPath: '', projectId: 'q', trackId: null });
    expect(remembered).toEqual({ project: { projectPath: APP, projectId: 'q', trackId: null }, options: { model: 'opus', runtime: 'codex' } });
    const fresh = await split.splitSpecFor({ sessionId: 'S2', projectPath: '/demo/other', runtime: 'opencode' });
    expect(fresh).toEqual({ project: { projectPath: '/demo/other', projectId: null, trackId: null }, options: { model: 'sonnet', runtime: 'opencode' } });
    expect(mocks.resolveDefaults).toHaveBeenCalledTimes(1);
    const fallback = await split.splitSpecFor({ sessionId: 'S3', projectPath: APP });
    expect(fallback.options.runtime).toBe('claude');
  });

  test('a session like this one has the permissions this one started with, whatever was chosen since', async () => {
    mocks.resolveDefaults.mockResolvedValue({ permissionMode: 'bypassPermissions' });
    split.rememberLaunchSpec('S1', { projectPath: APP }, { permissionMode: 'plan' });
    expect((await split.splitSpecFor({ sessionId: 'S1', projectPath: APP })).options.permissionMode).toBe('plan');
    expect((await split.splitSpecFor({ sessionId: 'S2', projectPath: APP })).options.permissionMode).toBe('bypassPermissions');
  });

  test('splitTargetFor takes the folder of the launch when the session has none', () => {
    split.rememberLaunchSpec('S1', { projectPath: APP }, {});
    expect(split.splitTargetFor({ sessionId: 'S1', projectId: 'p' })).toEqual({ projectPath: APP, projectId: 'p', trackId: null });
    expect(split.splitTargetFor({ sessionId: 'S1', projectPath: '/demo/here' }).projectPath).toBe('/demo/here');
    expect(split.splitTargetFor({ sessionId: 'S9' }).projectPath).toBe('');
  });

  test('splitSourceSession reads the session map, then the open terminals', () => {
    const mapped = keep('S1');
    openSessions.set('T1', partly<TerminalEntry>({ session: { sessionId: 'T1' } }));
    openSessions.set('T2', partly<TerminalEntry>({}));
    expect(split.splitSourceSession('S1')).toBe(mapped);
    expect(split.splitSourceSession('T1')).toEqual({ sessionId: 'T1' });
    expect([split.splitSourceSession('T2'), split.splitSourceSession('none'), split.splitSourceSession(''), split.splitSourceSession(3)]).toEqual([null, null, null, null]);
  });

  test('defaultSplitPlace puts the new pane beside the target', () => {
    split.defaultSplitPlace('S1', { direction: 'right', scope: 'main' })('S2');
    expect(mocks.placeTileSplit).toHaveBeenCalledWith('S1', 'S2', { direction: 'right', scope: 'main' });
  });

  test('with the Overview open, the new session is a result of its search: it has a card', () => {
    split.defaultSplitPlace('S1', {})('S2');
    expect(mocks.keepInSearch).not.toHaveBeenCalled();
    mocks.overviewOpen.mockReturnValueOnce(true);
    split.defaultSplitPlace('S1', {})('S3');
    expect(mocks.keepInSearch.mock.calls).toEqual([['S3']]);
    expect(mocks.refreshOverview).toHaveBeenCalledTimes(1);
    expect(mocks.placeTileSplit).toHaveBeenCalledWith('S1', 'S3', { direction: undefined, scope: undefined });
  });

  test('normalizeSplitKind keeps the four kinds, with the path of a terminal, and reads anything else as none', () => {
    const cases: Array<[unknown, SplitKind]> = [
      [{ terminal: true }, { terminal: true }],
      [
        { terminal: true, path: '/demo/docs' },
        { terminal: true, path: '/demo/docs' },
      ],
      [{ terminal: true, path: '' }, { terminal: true }],
      [{ terminal: true, path: 4 }, { terminal: true }],
      [{ runtime: 'codex' }, { runtime: 'codex' }],
      [
        { runtime: 'codex', configure: true },
        { runtime: 'codex', configure: true },
      ],
      [{ runtime: 'codex', configure: 1 }, { runtime: 'codex' }],
      [{ runtime: 'vim' }, null],
      [{ runtime: 5 }, null],
      [{ terminal: 1 }, null],
      ['terminal', null],
      [null, null],
    ];
    for (const [kind, expected] of cases) expect(split.normalizeSplitKind(kind)).toEqual(expected);
  });

  test('splitFormOverrides fills the form with the options it takes and leaves the others to the defaults', () => {
    expect(split.splitFormOverrides('claude', { model: 'sonnet', effort: 'nope', bogus: 1, worktree: false })).toEqual({ model: 'sonnet', worktree: false });
    expect(split.splitFormOverrides('opencode', { worktree: false })).toEqual({});
  });
});

describe('splitSession', () => {
  test('a session that is not known starts nothing', async () => {
    expect(await split.splitSession('gone')).toBeNull();
    expect(mocks.launchNew).not.toHaveBeenCalled();
    expect(mocks.launchTerminal).not.toHaveBeenCalled();
  });

  test('like the session: it is launched with what it was launched with, and the new pane goes beside it', async () => {
    keep('S1');
    split.rememberLaunchSpec('S1', { projectPath: APP, projectId: 'p', trackId: 't' }, { model: 'opus', runtime: 'codex' });
    expect(await split.splitSession('S1', { direction: 'down' })).toBe('NEW');
    expect(mocks.launchNew).toHaveBeenCalledWith({ projectPath: APP, projectId: 'p', trackId: 't' }, { model: 'opus', runtime: 'codex' }, { focus: false });
    expect(mocks.placeTileSplit).toHaveBeenCalledWith('S1', 'NEW', { direction: 'down', scope: 'main' });
  });

  test('another CLI: the folder defaults with that CLI, without the project and the track of the defaults, and the caller places it', async () => {
    keep('S1');
    const place = vi.fn<(newId: string) => void>();
    expect(await split.splitSession('S1', { kind: { runtime: 'opencode' }, place })).toBe('NEW');
    expect(mocks.launchNew).toHaveBeenCalledWith({ projectPath: APP, projectId: 'p', trackId: 't' }, { model: 'sonnet', runtime: 'opencode' }, { focus: false });
    expect([place.mock.calls, mocks.placeTileSplit.mock.calls.length]).toEqual([[['NEW']], 0]);
  });

  test('a terminal opens in the folder of the session, or in the folder asked for', async () => {
    keep('S1');
    await split.splitSession('S1', { kind: { terminal: true } });
    expect(mocks.launchTerminal).toHaveBeenLastCalledWith({ projectPath: APP, projectId: 'p', trackId: 't' }, { show: false });
    expect(await split.splitSession('S1', { kind: { terminal: true, path: '/demo/docs' } })).toBe('T2');
    expect(mocks.launchTerminal).toHaveBeenLastCalledWith({ projectPath: '/demo/docs', projectId: 'p', trackId: 't' }, { show: false });
    expect(mocks.launchNew).not.toHaveBeenCalled();
  });

  test('a terminal session splits into a terminal, like itself', async () => {
    keep('T1', { type: 'terminal' });
    expect(await split.splitSession('T1')).toBe('T2');
    expect(mocks.launchTerminal).toHaveBeenCalledTimes(1);
  });

  test('a terminal of a CLI the user added splits into another one of it; a terminal asked for from it is a shell', async () => {
    const otherCli = { id: 'mine', name: 'Mine' };
    keep('T1', { type: 'terminal', otherCli });
    await split.splitSession('T1');
    expect(mocks.launchTerminal).toHaveBeenLastCalledWith({ projectPath: APP, projectId: 'p', trackId: 't', otherCli }, { show: false });
    await split.splitSession('T1', { kind: { terminal: true } });
    expect(mocks.launchTerminal).toHaveBeenLastCalledWith({ projectPath: APP, projectId: 'p', trackId: 't' }, { show: false });
  });

  test('a launch that gives no id places nothing', async () => {
    keep('S1');
    mocks.launchNew.mockResolvedValue(undefined);
    expect(await split.splitSession('S1')).toBeNull();
    mocks.launchTerminal.mockResolvedValue('');
    expect(await split.splitSession('S1', { kind: { terminal: true } })).toBeNull();
    expect(mocks.placeTileSplit).not.toHaveBeenCalled();
  });

  test('a "configure…" kind opens the form for that CLI and starts nothing itself', async () => {
    keep('S1');
    const configure = vi.spyOn(split.sessionSplitCalls, 'splitSessionWithConfiguration').mockResolvedValue(undefined);
    expect(await split.splitSession('S1', { direction: 'right', kind: { runtime: 'codex', configure: true } })).toBeNull();
    expect(configure).toHaveBeenCalledWith('S1', { direction: 'right', scope: 'main', place: undefined, runtime: 'codex' });
    expect(mocks.launchNew).not.toHaveBeenCalled();
  });
});

describe('splitSessionWithConfiguration', () => {
  test('a session that is not known has no form', async () => {
    await split.splitSessionWithConfiguration('gone');
    expect(mocks.showDialog).not.toHaveBeenCalled();
  });

  test('a terminal with no CLI asked for is a plain split', async () => {
    keep('T1', { type: 'terminal' });
    const plain = vi.spyOn(split.sessionSplitCalls, 'splitSession').mockResolvedValue(null);
    await split.splitSessionWithConfiguration('T1', { direction: 'down' });
    expect(plain).toHaveBeenCalledWith('T1', { direction: 'down', scope: 'main', place: undefined });
    expect(mocks.showDialog).not.toHaveBeenCalled();
  });

  test("the session's own CLI: the form is filled with what it was launched with, without a worktree", async () => {
    keep('S1', { runtime: '' });
    split.rememberLaunchSpec('S1', { projectPath: APP, projectId: 'p', trackId: 't' }, { model: 'opus', worktree: true, runtime: 'claude' });
    await split.splitSessionWithConfiguration('S1');
    const [project, cli, form] = must(mocks.showDialog.mock.calls[0]);
    expect([project, cli, form.overrides]).toEqual([{ projectPath: APP, projectId: 'p', trackId: 't' }, 'claude', { model: 'opus', worktree: false }]);
  });

  test('another CLI: the form is filled with the folder defaults, and what it starts is placed beside the session', async () => {
    keep('S1', { runtime: 'claude' });
    const place = vi.fn();
    await split.splitSessionWithConfiguration('S1', { runtime: 'opencode', place });
    const [project, cli, form] = must(mocks.showDialog.mock.calls[0]);
    expect([project, cli, form.overrides]).toEqual([{ projectPath: APP, projectId: 'p', trackId: 't' }, 'opencode', {}]);
    await form.onStart({ runtime: 'opencode' });
    expect(mocks.launchNew).toHaveBeenCalledWith(project, { runtime: 'opencode' }, { focus: false });
    expect(place).toHaveBeenCalledWith('NEW');
  });

  test('the form places the pane in the layout by default, and a start that fails or gives no id places nothing', async () => {
    keep('S1', { runtime: 'claude' });
    await split.splitSessionWithConfiguration('S1', { direction: 'right', scope: 'window' });
    const { onStart } = must(mocks.showDialog.mock.calls[0])[2];
    await onStart({});
    expect(mocks.placeTileSplit).toHaveBeenCalledWith('S1', 'NEW', { direction: 'right', scope: 'window' });
    mocks.placeTileSplit.mockClear();
    mocks.launchNew.mockResolvedValueOnce(null);
    await onStart({});
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    mocks.launchNew.mockRejectedValueOnce(new Error('no'));
    await onStart({});
    expect(mocks.placeTileSplit).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

describe('the split menus', () => {
  const start = vi.fn<(kind: SplitKind) => unknown>();
  const CLIS = ['Claude', 'Codex', 'OpenCode'];
  const labels = (items: SplitMenuItem[]): Array<string | undefined> => items.map((item) => item.label);
  beforeEach(() => {
    start.mockReset();
  });

  test("without a session: like Claude, each CLI, one terminal and each CLI's form", () => {
    const items = split.splitKindItems(null, start);
    expect(labels(items)).toEqual(['Like this session', undefined, ...CLIS, 'Terminal', undefined, ...CLIS.map((name) => `${name}, configure…`)]);
    expect(itemOf(items, 'Like this session').hint).toBe('Claude');
    for (const item of items) item.onClick?.();
    expect(start.mock.calls.map((call) => call[0])).toEqual([null, { runtime: 'claude' }, { runtime: 'codex' }, { runtime: 'opencode' }, { terminal: true }, { runtime: 'claude', configure: true }, { runtime: 'codex', configure: true }, { runtime: 'opencode', configure: true }]);
  });

  test("each CLI says the permissions it starts with in the session's folder; what goes on as the session is says none", async () => {
    const getEffectiveSettings = vi.fn(() => Promise.resolve({ permissionMode: 'auto' }));
    window.api = partly<typeof window.api>({ getEffectiveSettings, getSetting: () => Promise.resolve(null) });
    const items = split.splitKindItems({ sessionId: 'S1', projectPath: APP }, start);
    expect(getEffectiveSettings).not.toHaveBeenCalled();
    expect(await Promise.all(items.map(async (item) => item.hintLater?.()))).toEqual([undefined, undefined, 'Auto', '', '', undefined, undefined, undefined, undefined, undefined]);
    expect(getEffectiveSettings).toHaveBeenCalledExactlyOnceWith(APP);
    expect(split.splitKindItems(null, start).every((item) => item.hintLater === undefined)).toBe(true);
  });

  test('a terminal of a CLI the user added names it', () => {
    const items = split.splitKindItems({ sessionId: 'T1', type: 'terminal', otherCli: { id: 'mine', name: 'Mine' } }, start);
    expect(itemOf(items, 'Like this session').hint).toBe('Mine');
  });

  test('a terminal session says so, and a CLI session names its CLI', () => {
    const terminal = split.splitKindItems({ sessionId: 'T1', type: 'terminal' }, start);
    expect(itemOf(terminal, 'Like this session').hint).toBe('Terminal');
    const codex = split.splitKindItems({ sessionId: 'S1', runtime: 'codex' }, start);
    expect(itemOf(codex, 'Like this session').hint).toBe('Codex');
    expect(itemOf(codex, 'Terminal').hint).toBeUndefined();
  });

  test('a project with several folders gets a terminal in each, and one with a single folder or none gets one row', () => {
    keep('S1');
    mocks.projectForSession.mockReturnValue({ project: { root: '/demo/shop', folders: [{ path: '/demo/docs' }] } });
    const rows = split.splitKindItems({ sessionId: 'S1', projectPath: APP }, start).filter((item) => item.label === 'Terminal');
    // The first row is the session's own folder; the project's own folder has no hint.
    expect(rows.map((row) => row.hint)).toEqual(['in demo/app', '', 'in demo/docs']);
    for (const row of rows) clickOf(row)();
    expect(start.mock.calls.map((call) => call[0])).toEqual([{ terminal: true }, { terminal: true, path: '/demo/shop' }, { terminal: true, path: '/demo/docs' }]);
    mocks.projectForSession.mockReturnValue({ project: { root: APP } });
    expect(split.splitKindItems({ sessionId: 'S1', projectPath: APP }, start).filter((item) => item.label === 'Terminal')).toHaveLength(1);
    mocks.projectForSession.mockReturnValue(null);
    expect(split.splitKindItems({ sessionId: 'S1', projectPath: APP }, start).filter((item) => item.label === 'Terminal')).toHaveLength(1);
  });

  test("projects that are not there yet leave the session's own terminal", () => {
    mocks.projectForSession.mockImplementation(() => {
      throw new Error('not installed');
    });
    expect(split.splitKindItems({ sessionId: 'S1', projectPath: APP }, start).filter((item) => item.label === 'Terminal')).toHaveLength(1);
  });

  test('no menu for no session, an archived one, or a project window', () => {
    expect(split.splitMenuItems(null)).toEqual([]);
    expect(split.splitMenuItems({ sessionId: '' })).toEqual([]);
    expect(split.splitMenuItems({ sessionId: 'S1', archived: true })).toEqual([]);
    setProjectWindowInfo({ tab: 'overview' });
    expect(split.splitMenuItems({ sessionId: 'S1' })).toEqual([]);
  });

  test("Split, Split right and Split down each hold the kinds, then the session window's items; all are the overview's to replace", () => {
    mocks.windowItems.mockReturnValue([{ label: 'Open in new window' }]);
    const items = split.splitMenuItems({ sessionId: 'S1', runtime: 'codex' });
    expect(labels(items)).toEqual(['Split', 'Split right', 'Split down', 'Open in new window', undefined]);
    expect(items.every((item) => item.splitItem === true)).toBe(true);
    expect([itemOf(items, 'Split').icon, itemOf(items, 'Split right').icon, itemOf(items, 'Split down').icon]).toEqual(['split:14', 'right:14', 'down:14']);
  });

  test('a kind chosen in a submenu splits the session that way, and a split that fails is logged', async () => {
    const run = vi.spyOn(split.sessionSplitCalls, 'splitSession').mockResolvedValue('NEW');
    const items = split.splitMenuItems({ sessionId: 'S1', runtime: 'codex' });
    const chooseTerminal = (label: string): SplitMenuItem => itemOf(itemOf(items, label).submenu ?? [], 'Terminal');
    await clickOf(chooseTerminal('Split right'))();
    expect(run).toHaveBeenLastCalledWith('S1', { direction: 'right', scope: 'main', kind: { terminal: true } });
    await clickOf(chooseTerminal('Split down'))();
    expect(run).toHaveBeenLastCalledWith('S1', { direction: 'down', scope: 'main', kind: { terminal: true } });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    run.mockRejectedValueOnce(new Error('no'));
    await clickOf(chooseTerminal('Split'))();
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

test("the layouts of this window's page are the ones of its scope, not a session window's", () => {
  const [page, away] = [
    { id: 'L1', scope: 'main' },
    { id: 'W1', scope: 'window:w1' },
  ];
  mocks.layouts.mockReturnValue([page, away]);
  expect(split.splitLayouts()).toEqual([page]);
});
