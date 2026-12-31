// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The track menu, where a session can be moved, forking, and the menu of a session (menus-items.ts), over a stand-in for what the list
// reads from the page. Each row is built for each shape of project and session, and what its click asks of the page is checked.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { Mock } from 'vitest';

vi.mock('../claude-account/ClaudeDirPicker', () => ({ openNewAccountDialog: vi.fn(), openProjectAccountPicker: vi.fn() }));
vi.mock('./menus-ask', () => ({ askRepoMode: vi.fn() }));
const made = vi.hoisted(() => ({ ids: new Set<string>(), show: vi.fn() }));
vi.mock('../../state/session-changes', () => ({ hasSessionChanges: (id: string) => made.ids.has(id) }));
vi.mock('../session-changes/SessionChangesDialog', () => ({ showSessionChanges: made.show }));
vi.mock('../../ui/overlay-target', () => ({ alertOnTarget: vi.fn(), confirmOnTarget: vi.fn(() => true) }));

import type { MenuItem } from '../../ui/menu-model';
import { alertOnTarget, confirmOnTarget } from '../../ui/overlay-target';
import { setListEnv, setStandIns } from './list-env';
import type { ListEnv } from './list-env';
import { forkSessionInPlace, sessionMenuItems, sessionMoveItems, trackMenuItems } from './menus-items';
import type { PProject, PSession, PTrack } from './types';
import { partly, unchecked } from '../../../../testing/stand-in';

const project = (extra: Record<string, unknown> = {}): PProject => partly<PProject>({ id: 'p1', name: 'Shop', root: '/demo/shop', tracks: [], folders: [], ...extra });
const track = (extra: Record<string, unknown> = {}): PTrack => partly<PTrack>({ id: 't1', name: 'Build', status: 'active', ...extra });
const session = (extra: Record<string, unknown> = {}): PSession => ({ sessionId: 's1', runtime: 'claude', projectPath: '/demo/shop', ...extra });
const target = { projectId: 'p1', projectPath: '/demo/shop' };

type Mocks = (name: string) => Mock;

function makeEnv(values: Record<string, unknown> = {}): { env: ListEnv; m: Mocks } {
  const made = new Map<string, unknown>(
    Object.entries({
      launchTargetFor: vi.fn(() => target),
      starIconSvg: vi.fn(() => '<svg></svg>'),
      pathBasename: vi.fn((path: string) => path.split('/').pop() ?? ''),
      sessionsOfTrack: vi.fn(() => []),
      projectForSession: vi.fn(() => null),
      isSessionRunning: vi.fn(() => false),
      isDismissibleSession: vi.fn(() => false),
      sessionTitle: vi.fn(() => 'Fix it'),
      currentLaunchIndex: vi.fn(() => ({})),
      responseReadySessions: new Set<string>(),
      splitMenuItems: undefined,
      launchMenuItems: undefined,
      cachedProjectTreeAll: undefined,
      ...values,
    }),
  );
  const get = (name: string | symbol): unknown => {
    if (typeof name !== 'string') return undefined;
    if (!made.has(name)) made.set(name, vi.fn());
    return made.get(name);
  };
  return { env: new Proxy<ListEnv>(partly<ListEnv>({}), { get: (_t, name) => get(name) }), m: (name) => unchecked<Mock>(get(name)) };
}

const labels = (items: ReadonlyArray<unknown>): string[] => unchecked<MenuItem[]>(items).map((item) => item.label ?? unchecked<{ head?: string }>(item).head ?? '---');
const named = (items: ReadonlyArray<unknown>, label: string): MenuItem => {
  const found = unchecked<MenuItem[]>(items).find((item) => item.label === label);
  if (!found) throw new Error(`no row ${label}`);
  return found;
};
const submenu = (item: MenuItem): MenuItem[] => unchecked<MenuItem[]>(item.submenu);

let m: Mocks;
let restore: ListEnv;
const api = {
  updateTrack: vi.fn<(id: string, fields: Record<string, unknown>) => Promise<unknown>>(),
  setSessionAssignment: vi.fn<(id: string, projectId: string | null, trackId: string | null) => Promise<unknown>>(),
  createTrack: vi.fn<(projectId: string, fields: Record<string, unknown>) => Promise<unknown>>(),
  writeClipboard: vi.fn<(text: string) => unknown>(),
};

function setup(values: Record<string, unknown> = {}): void {
  const made = makeEnv(values);
  m = made.m;
  restore = setListEnv(made.env);
}

beforeEach(() => {
  api.updateTrack.mockResolvedValue(undefined);
  api.setSessionAssignment.mockResolvedValue(undefined);
  window.api = unchecked<typeof window.api>(api);
  vi.mocked(confirmOnTarget).mockReturnValue(true);
  setup();
});

afterEach(() => {
  setListEnv(restore);
  setStandIns(null);
  vi.clearAllMocks();
});

describe('the menu of a track', () => {
  test('a track of a project with no attached folders and no sessions', () => {
    const items = trackMenuItems(project({ folders: undefined }), track());
    expect(labels(items)).toEqual(['New session', 'New scheduled task…', 'Show all sessions', '---', 'Rename…', 'Sessions start in', 'CLI', '---', 'Mark as done', 'Delete track…']);
    const cwd = submenu(named(items, 'Sessions start in'));
    expect(labels(cwd)).toEqual(['Project default (shop)']);
    expect(cwd[0]?.hint).toBe('current');
    expect(named(items, 'CLI').hint).toBe('ask');
  });

  test("a latest session to resume, a project folder that is not the default, attached folders, the track's own folder and CLI", () => {
    const sessions = [session({ sessionId: 'old' })];
    setup({ sessionsOfTrack: vi.fn(() => sessions) });
    const p = project({ defaultCwd: '/demo/shop/web', folders: [{ path: '/demo/docs' }] });
    const items = trackMenuItems(p, track({ cwd: '/demo/docs', cli: 'codex', status: 'done' }));
    named(items, 'Resume latest').onClick?.();
    expect(m('openSession')).toHaveBeenCalledWith(sessions[0]);
    const cwd = submenu(named(items, 'Sessions start in'));
    expect(labels(cwd)).toEqual(['Project default (web)', 'Project folder (shop)', 'docs']);
    expect(cwd.map((o) => o.hint)).toEqual(['', '', 'current']);
    expect(named(items, 'Sessions start in').hint).toBe('docs');
    const cli = submenu(named(items, 'CLI'));
    expect(labels(cli)).toEqual(['Ask each time', 'Claude', 'Codex', 'OpenCode']);
    expect(named(items, 'CLI').hint).toBe('Codex');
    expect(cli.map((o) => o.muted)).toEqual([false, false, true, false]);
    expect(labels(items)).toContain('Reopen track');
  });

  test('each row asks the page for what it says', async () => {
    const p = project({ folders: [{ path: '/demo/docs' }] });
    const t = track();
    const items = trackMenuItems(p, t);
    named(items, 'New scheduled task…').onClick?.();
    expect(m('showScheduleDialog')).toHaveBeenCalledWith({ projectId: 'p1', trackId: 't1', project: p });
    named(items, 'Show all sessions').onClick?.();
    expect(m('showTrackInDrawer')).toHaveBeenCalledWith(p, 't1');
    named(items, 'Rename…').onClick?.();
    expect(m('renameTrackFlow')).toHaveBeenCalledWith(p, t);
    named(items, 'Mark as done').onClick?.();
    expect(m('toggleTrackDone')).toHaveBeenCalledWith(p, t, expect.any(Function));
    named(items, 'Delete track…').onClick?.();
    expect(m('deleteTrackFlow')).toHaveBeenCalledWith(p, t);
    for (const option of submenu(named(items, 'Sessions start in'))) await option.onClick?.();
    expect(api.updateTrack.mock.calls.map((call) => call[1])).toEqual([{ cwd: null }, { cwd: '/demo/docs' }]);
    for (const option of submenu(named(items, 'CLI'))) await option.onClick?.();
    expect(api.updateTrack).toHaveBeenLastCalledWith('t1', { cli: 'opencode' });
    expect(m('loadProjects')).toHaveBeenCalled();
  });

  test('a change main refuses is told to the user and does not load the projects again', async () => {
    api.updateTrack.mockResolvedValue({ error: 'locked' });
    const items = trackMenuItems(project(), track());
    await named(items, 'Mark as done').onClick?.();
    await submenu(named(items, 'CLI'))[0]?.onClick?.();
    expect(alertOnTarget).toHaveBeenCalledWith('locked');
    expect(m('loadProjects')).not.toHaveBeenCalled();
  });
});

describe('where a session can be moved', () => {
  const projects = (): PProject[] => [project({ id: 'p2', name: 'Docs', tracks: [track({ id: 'a', name: 'Alpha' }), track({ id: 'b', name: 'Beta', status: 'done' })] }), project({ id: 'p3', name: 'Blog', tracks: undefined }), project({ id: 'p4', name: 'Old', status: 'done' }), project({ id: 'p1', name: 'Shop' })];

  test('a session of a project: its tracks, General, a new track, and the other projects behind one row', async () => {
    const own = project({ tracks: [track({ id: 't1', name: 'Build' }), track({ id: 't2', name: 'Old', status: 'done' }), track({ id: 't3', name: 'Ship' })] });
    setup({ projectForSession: vi.fn(() => ({ project: own })), cachedProjectTreeAll: { projects: projects() } });
    const s = session({ projectId: 'p1', trackId: 't3' });
    const items = sessionMoveItems(s, { inMenu: true });
    expect(labels(items)).toEqual(['Move within Shop', 'Build', 'Ship', 'General', 'New track from here…', '---', 'Move to project', '---', 'Remove from Shop…']);
    expect(named(items, 'Ship')).toMatchObject({ muted: true, hint: 'current', onClick: null });
    expect(named(items, 'Build')).toMatchObject({ muted: false, hint: '' });
    await named(items, 'Build').onClick?.();
    expect(api.setSessionAssignment).toHaveBeenCalledWith('s1', 'p1', 't1');
    expect(s).toMatchObject({ projectId: 'p1', trackId: 't1' });
    await named(items, 'General').onClick?.();
    expect(s.trackId).toBeNull();
    const rows = submenu(named(items, 'Move to project'));
    expect(labels(rows)).toEqual(['Docs', 'Blog']);
    const docs = submenu(named(rows, 'Docs'));
    expect(labels(docs)).toEqual(['General', 'Alpha']);
    await named(docs, 'Alpha').onClick?.();
    expect(api.setSessionAssignment).toHaveBeenLastCalledWith('s1', 'p2', 'a');
    await named(docs, 'General').onClick?.();
    await named(rows, 'Blog').onClick?.();
    expect(api.setSessionAssignment).toHaveBeenLastCalledWith('s1', 'p3', null);
  });

  test('a session in General has General as current, and one that is not in a track can be moved to any', () => {
    const own = project({ tracks: [track({ id: 't1', name: 'Build' })] });
    setup({ projectForSession: vi.fn(() => ({ project: own })) });
    const items = sessionMoveItems(session({ projectId: 'p1' }));
    expect(named(items, 'General')).toMatchObject({ muted: true, hint: 'current', onClick: null });
    expect(labels(items)).not.toContain('Move to project');
  });

  test('a project with no tracks list has none to move within', () => {
    setup({ projectForSession: vi.fn(() => ({ project: project({ tracks: undefined }) })) });
    expect(labels(sessionMoveItems(session({ projectId: 'p1' })))).toEqual(['Move within Shop', 'General', 'New track from here…', '---', 'Remove from Shop…']);
  });

  test('a move main refuses is told and changes nothing; a terminal session is kept as it moves', async () => {
    const own = project({ tracks: [track({ id: 't1', name: 'Build' })] });
    setup({ projectForSession: vi.fn(() => ({ project: own })) });
    const s = session({ projectId: 'p1', type: 'terminal' });
    const items = sessionMoveItems(s);
    api.setSessionAssignment.mockResolvedValueOnce({ error: 'no way' });
    await named(items, 'Build').onClick?.();
    expect(alertOnTarget).toHaveBeenCalledWith('no way');
    expect(s.trackId).toBeUndefined();
    await named(items, 'Build').onClick?.();
    expect(m('persistTerminalSession')).toHaveBeenCalledWith(s);
    expect(m('loadProjects')).toHaveBeenCalledTimes(1);
  });

  test('a new track from the menu: a name is asked, the track made, and the session moved into it', async () => {
    setup({ projectForSession: vi.fn(() => ({ project: project() })), showPromptDialog: vi.fn(() => Promise.resolve('Fresh')) });
    api.createTrack.mockResolvedValue({ track: { id: 'new' } });
    const s = session({ projectId: 'p1' });
    await named(sessionMoveItems(s), 'New track from here…').onClick?.();
    expect(api.createTrack).toHaveBeenCalledWith('p1', { name: 'Fresh', cwd: null });
    expect(api.setSessionAssignment).toHaveBeenCalledWith('s1', 'p1', 'new');
  });

  test('a new track with no name, or that cannot be made, moves nothing', async () => {
    setup({ projectForSession: vi.fn(() => ({ project: project() })), showPromptDialog: vi.fn().mockResolvedValueOnce('').mockResolvedValue('Fresh') });
    const items = sessionMoveItems(session({ projectId: 'p1' }));
    await named(items, 'New track from here…').onClick?.();
    expect(api.createTrack).not.toHaveBeenCalled();
    api.createTrack.mockResolvedValue({ error: 'taken' });
    await named(items, 'New track from here…').onClick?.();
    expect(alertOnTarget).toHaveBeenCalledWith('taken');
    expect(api.setSessionAssignment).not.toHaveBeenCalled();
  });

  test('a session outside every project: the others are the whole menu, or the menu has a heading for them', () => {
    setup({ projectForSession: vi.fn(() => null), cachedProjectTreeAll: { projects: projects() } });
    expect(labels(sessionMoveItems(session()))).toEqual(['Move to project', 'Docs', 'Blog', 'Shop']);
    expect(labels(sessionMoveItems(session(), { inMenu: true }))).toEqual(['Move to project']);
    setup({ projectForSession: vi.fn(() => null), cachedProjectTreeAll: { projects: undefined } });
    expect(sessionMoveItems(session())).toEqual([]);
    setup({ projectForSession: vi.fn(() => null), cachedProjectTreeAll: null });
    expect(sessionMoveItems(session())).toEqual([]);
  });

  test('a session filed by its folder says so; a project the session is filed in but the tree does not have names it generally', () => {
    setup({ projectForSession: vi.fn(() => ({ project: project(), byCwd: true })) });
    expect(labels(sessionMoveItems(session()))).toContain('Filed by its folder');
    setup({ projectForSession: vi.fn(() => ({ project: project(), byCwd: false })) });
    expect(labels(sessionMoveItems(session()))).not.toContain('Filed by its folder');
    setup({ projectForSession: vi.fn(() => ({ byCwd: true })) });
    expect(labels(sessionMoveItems(session()))).toEqual(['Filed by its folder']);
  });

  test('Remove from the project asks first, then moves the session out', async () => {
    setup({ projectForSession: vi.fn(() => ({ project: project() })) });
    const s = session({ projectId: 'p1' });
    const remove = named(sessionMoveItems(s), 'Remove from Shop…');
    vi.mocked(confirmOnTarget).mockReturnValueOnce(false);
    remove.onClick?.();
    expect(api.setSessionAssignment).not.toHaveBeenCalled();
    remove.onClick?.();
    expect(confirmOnTarget).toHaveBeenLastCalledWith(expect.stringContaining('Remove Fix it from Shop?'));
    await vi.waitFor(() => {
      expect(api.setSessionAssignment).toHaveBeenCalledWith('s1', null, null);
    });
  });

  test('with no project known it says "project" and "its project"', () => {
    setup({ projectForSession: vi.fn(() => null) });
    const remove = named(sessionMoveItems(session({ projectId: 'gone' })), 'Remove from project…');
    remove.onClick?.();
    expect(confirmOnTarget).toHaveBeenCalledWith(expect.stringContaining('from its project?'));
  });
});

describe('forking a session', () => {
  test('it starts in the folder of the session, in the track it is in', () => {
    const own = project({ tracks: [track({ id: 't1' })] });
    setup({ projectForSession: vi.fn(() => ({ project: own })), launchTargetFor: vi.fn((_p: PProject, t: PTrack | null) => ({ ...target, trackId: t?.id ?? null })) });
    const s = session({ trackId: 't1' });
    forkSessionInPlace(s);
    expect(m('forkSession')).toHaveBeenCalledWith(s, { ...target, trackId: 't1', projectPath: '/demo/shop' });
  });

  test('a session in no track, or of a project with no tracks list, or of no project', () => {
    setup({ projectForSession: vi.fn(() => ({ project: project({ tracks: undefined }) })), launchTargetFor: vi.fn((_p: PProject, t: PTrack | null) => ({ ...target, trackId: t?.id ?? null })) });
    forkSessionInPlace(session({ trackId: 'gone' }));
    expect(m('forkSession')).toHaveBeenLastCalledWith(expect.anything(), { ...target, trackId: null, projectPath: '/demo/shop' });
    setup({ projectForSession: vi.fn(() => null) });
    forkSessionInPlace(session({ projectPath: '/demo/loose' }));
    expect(m('forkSession')).toHaveBeenCalledWith(expect.anything(), { projectPath: '/demo/loose' });
  });
});

describe('the menu of a session', () => {
  test('one that changed something in Axiboard shows what', () => {
    setup({ projectForSession: vi.fn(() => null) });
    made.ids.add('s1');
    const items = sessionMenuItems(session());
    made.ids.clear();
    expect(labels(items).slice(3, 6)).toEqual(['View messages', 'Changes it made', 'Continue in…']);
    named(items, 'Changes it made').onClick?.();
    expect(made.show).toHaveBeenCalledWith('s1', 'Fix it');
  });

  test('a Claude session that is not running: resume, fork, mark, view, then the state rows', () => {
    setup({ projectForSession: vi.fn(() => null) });
    const s = session({ starred: true, archived: 1 });
    const items = sessionMenuItems(s);
    expect(labels(items)).toEqual(['Resume with config…', 'Fork', 'Mark as unread', 'View messages', 'Continue in…', 'Link pull request…', 'Unpin session', 'Rename…', 'Copy session ID', 'Unarchive']);
    named(items, 'Resume with config…').onClick?.();
    expect(m('showResumeSessionDialog')).toHaveBeenCalledWith(s);
    named(items, 'Mark as unread').onClick?.();
    expect(m('markUnread')).toHaveBeenCalledWith('s1');
    expect(m('refreshSidebar')).toHaveBeenCalledTimes(1);
    named(items, 'View messages').onClick?.();
    expect(m('showJsonlViewer')).toHaveBeenCalledWith(s);
    named(items, 'Continue in…').onClick?.();
    expect(m('showContinueDialog')).toHaveBeenCalledWith('s1', undefined, undefined);
    named(items, 'Unpin session').onClick?.();
    expect(m('toggleSessionStar')).toHaveBeenCalledWith(s);
    named(items, 'Rename…').onClick?.();
    expect(m('renameSessionFlow')).toHaveBeenCalledWith(s);
    named(items, 'Copy session ID').onClick?.();
    expect(api.writeClipboard).toHaveBeenCalledWith('s1');
    named(items, 'Unarchive').onClick?.();
    expect(m('toggleArchiveSession')).toHaveBeenCalledWith(s);
  });

  test('a running session can be stopped, a read one marked unread again, and a Fork goes through the stand-in', () => {
    const fork = vi.fn();
    setup({ isSessionRunning: vi.fn(() => true), responseReadySessions: new Set(['s1']), projectForSession: vi.fn(() => null) });
    setStandIns((name) => (name === 'forkSessionInPlace' ? fork : undefined));
    const s = session();
    const items = sessionMenuItems(s);
    expect(labels(items)).toContain('Stop');
    expect(labels(items)).not.toContain('Resume with config…');
    expect(labels(items)).toContain('Mark as read');
    named(items, 'Stop').onClick?.();
    expect(m('confirmAndStopSession')).toHaveBeenCalledWith('s1');
    named(items, 'Mark as read').onClick?.();
    expect(m('clearUnread')).toHaveBeenCalledWith('s1');
    named(items, 'Fork').onClick?.();
    expect(fork).toHaveBeenCalledWith(s);
    expect(labels(items)).toContain('Archive');
  });

  test('a terminal has no resume, fork, marks, messages or archive; one that never started can be dismissed', () => {
    setup({ isDismissibleSession: vi.fn(() => true), projectForSession: vi.fn(() => null) });
    const items = sessionMenuItems(session({ type: 'terminal' }));
    expect(labels(items)).toEqual(['Pin session', 'Rename…', 'Copy session ID', 'Dismiss']);
    named(items, 'Dismiss').onClick?.();
    expect(m('dismissSession')).toHaveBeenCalledWith('s1');
  });

  test('the split rows, and who launched it or whom it launched, between separators; none when the page has neither', () => {
    setup({
      splitMenuItems: vi.fn(() => [{ label: 'Split right' }]),
      launchMenuItems: vi.fn(() => [{ label: 'Launched by x' }]),
      projectForSession: vi.fn(() => ({ project: project(), byCwd: true })),
    });
    const items = sessionMenuItems(session());
    expect(labels(items)).toEqual([
      'Resume with config…',
      'Fork',
      'Mark as unread',
      'View messages',
      'Continue in…',
      'Link pull request…',
      '---',
      'Launched by x',
      '---',
      'Move within Shop',
      'General',
      'New track from here…',
      '---',
      'Filed by its folder',
      '---',
      'Split right',
      'Pin session',
      'Rename…',
      'Copy session ID',
      'Archive',
    ]);
    expect(m('launchMenuItems')).toHaveBeenCalledWith(expect.anything(), {}, m('selectSession'));
  });

  test('a session with nothing to move and nothing to act on has only its state rows', () => {
    setup({ projectForSession: vi.fn(() => null) });
    const bare = sessionMenuItems(session({ type: 'terminal' }));
    expect(labels(bare)[0]).toBe('Pin session');
    expect(bare.some((item) => item.sep)).toBe(false);
  });

  test('actions and move rows with no state rows after them have no separator at the end', () => {
    setup({ projectForSession: vi.fn(() => ({ project: project() })), splitMenuItems: undefined });
    const items = sessionMenuItems(session());
    expect(items.at(-1)?.label).toBe('Archive');
    expect(items.filter((item) => item.sep)).toHaveLength(2);
  });
});
