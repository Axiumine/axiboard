// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Sessions list works out of a folder's sessions: which rows and groups show, in which order, and what each row says.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { setSessionAwaiting } from '../../../state/session-awaiting';
import { ICONS } from '../../../ui/icons';
import { harnessIcon } from '../../../ui/utils';
import { fakeEnv, folderData, sessionData } from './sessions-fixtures.scenarios';

vi.mock('./env', async () => ({ env: (await import('./sessions-fixtures.scenarios')).fakeEnv }));

import { folderId, hydrate, isSessionRunning, processProjectSessions, rowsOf, sessionRow, sessionStarColor, slugGroup, slugId, starIconSvg } from './model';
import type { ItemElement } from './model';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-06-15T12:00:00.000Z'));
  fakeEnv.reset();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('ids', () => {
  test('a slug and a folder id keep letters, digits, dash and underscore', () => {
    expect(slugId('fix the bug/now')).toBe('slug-fix_the_bug_now');
    expect(folderId('/work/my-app_2')).toBe('project-_work_my-app_2');
  });
});

describe('isSessionRunning', () => {
  test('a live PTY runs', () => {
    fakeEnv.activePtyIds.add('a');
    expect(isSessionRunning('a')).toBe(true);
  });

  test('a pending session runs until its process died', () => {
    fakeEnv.pendingSessions.set('p', {});
    fakeEnv.pendingSessions.set('dead', { exited: true });
    expect(isSessionRunning('p')).toBe(true);
    expect(isSessionRunning('dead')).toBe(false);
  });

  test('a pending session whose start failed, its terminal closed, does not', () => {
    fakeEnv.pendingSessions.set('failed', {});
    fakeEnv.openSessions.set('failed', { closed: true });
    expect(isSessionRunning('failed')).toBe(false);
    fakeEnv.openSessions.set('failed', { closed: false });
    expect(isSessionRunning('failed')).toBe(true);
  });

  test('any other session does not', () => {
    expect(isSessionRunning('none')).toBe(false);
  });
});

describe('processProjectSessions', () => {
  const ids = (items: { element: { id: string } }[]) => items.map((item) => item.element.id);

  test('ungrouped sessions, a slug with one session, and a slug group, newest first', () => {
    const project = folderData('/work/demo', [
      sessionData('u1', { modified: '2026-06-15T09:00:00.000Z' }),
      sessionData('g1', { slug: 'grp', modified: '2026-06-15T10:00:00.000Z' }),
      sessionData('g2', { slug: 'grp', modified: '2026-06-15T08:00:00.000Z' }),
      sessionData('solo', { slug: 'alone', modified: '2026-06-15T11:00:00.000Z' }),
    ]);
    const result = processProjectSessions(project, true);
    expect(result).not.toBeNull();
    expect(ids(result?.visible ?? [])).toEqual(['si-solo', 'slug-grp', 'si-u1']);
    expect(result?.older).toEqual([]);
    expect(result?.filtered).toHaveLength(4);
    expect(result?.sortOrderEntry).toEqual({ projectPath: '/work/demo', itemIds: ['si-solo', 'slug-grp', 'si-u1'] });
    const group = result?.visible.at(1);
    expect(group?.sortTime).toBe(new Date('2026-06-15T10:00:00.000Z').getTime());
    expect(group?.element.kind).toBe('slug');
  });

  test('a running or pinned session leads when the order is priority, and a group holds the flags of its sessions', () => {
    fakeEnv.sessionListPrefs = { ...fakeEnv.sessionListPrefs, order: 'priority' };
    fakeEnv.activePtyIds.add('run');
    const project = folderData('/work/demo', [
      sessionData('new', { modified: '2026-06-15T11:30:00.000Z' }),
      sessionData('run', { modified: '2026-06-14T11:30:00.000Z' }),
      sessionData('s1', { slug: 'g', starred: 1, modified: '2026-06-13T11:30:00.000Z' }),
      sessionData('s2', { slug: 'g', modified: '2026-06-13T10:30:00.000Z' }),
    ]);
    const result = processProjectSessions(project, true);
    expect(ids(result?.visible ?? [])).toEqual(['si-run', 'slug-g', 'si-new']);
    expect(result?.visible.map((item) => [item.running, item.pinned])).toEqual([
      [true, false],
      [false, true],
      [false, false],
    ]);
  });

  test('a group with a running session counts as running', () => {
    fakeEnv.pendingSessions.set('s2', {});
    const result = processProjectSessions(folderData('/work/demo', [sessionData('s1', { slug: 'g' }), sessionData('s2', { slug: 'g' })]), true);
    expect(result?.visible.at(0)?.running).toBe(true);
  });

  test('the rows keep the places they had, and a new one goes on top, unless the list is sorted again', () => {
    const project = folderData('/work/demo', [sessionData('a', { modified: '2026-06-15T09:00:00.000Z' }), sessionData('b', { modified: '2026-06-15T10:00:00.000Z' }), sessionData('c', { modified: '2026-06-15T08:00:00.000Z' })]);
    const previous = [{ projectPath: '/work/demo', itemIds: ['si-c', 'si-a'] }];
    expect(ids(processProjectSessions(project, false, previous)?.visible ?? [])).toEqual(['si-b', 'si-c', 'si-a']);
    expect(ids(processProjectSessions(project, true, previous)?.visible ?? [])).toEqual(['si-b', 'si-a', 'si-c']);
  });

  test('without a given order it reads the order the page kept', () => {
    fakeEnv.sortedOrder = [{ projectPath: '/work/demo', itemIds: ['si-b', 'si-a'] }];
    const project = folderData('/work/demo', [sessionData('a'), sessionData('b', { modified: '2026-06-15T05:00:00.000Z' })]);
    expect(ids(processProjectSessions(project, false)?.visible ?? [])).toEqual(['si-b', 'si-a']);
  });

  test('the filters keep the sessions that pass, and show every one of them', () => {
    fakeEnv.sessionListPrefs = { ...fakeEnv.sessionListPrefs, status: 'running' };
    fakeEnv.visibleSessionCount = 1;
    fakeEnv.activePtyIds.add('a');
    fakeEnv.activePtyIds.add('b');
    const project = folderData('/work/demo', [sessionData('a'), sessionData('b', { modified: '2026-06-15T10:00:00.000Z' }), sessionData('idle')]);
    const result = processProjectSessions(project, true);
    expect(result?.filtered.map((s) => s.sessionId)).toEqual(['a', 'b']);
    expect(result?.older).toEqual([]);
  });

  test('a status filter can ask which sessions need the user', () => {
    fakeEnv.sessionListPrefs = { ...fakeEnv.sessionListPrefs, status: 'attention' };
    fakeEnv.attentionSessions.add('wait');
    const result = processProjectSessions(folderData('/work/demo', [sessionData('wait'), sessionData('other')]), true);
    expect(result?.filtered.map((s) => s.sessionId)).toEqual(['wait']);
  });

  test('older sessions go behind the toggle', () => {
    fakeEnv.visibleSessionCount = 1;
    const project = folderData('/work/demo', [sessionData('new', { modified: '2026-06-15T11:00:00.000Z' }), sessionData('old', { modified: '2026-06-14T11:00:00.000Z' })]);
    const result = processProjectSessions(project, true);
    expect(ids(result?.visible ?? [])).toEqual(['si-new']);
    expect(ids(result?.older ?? [])).toEqual(['si-old']);
  });

  test('a folder whose sessions are all filtered out is left out, a search or not', () => {
    fakeEnv.sessionListPrefs = { ...fakeEnv.sessionListPrefs, status: 'running' };
    expect(processProjectSessions(folderData('/work/demo', [sessionData('a')]), true)).toBeNull();
    fakeEnv.reset();
    fakeEnv.searchMatchIds = new Set(['zzz']);
    expect(processProjectSessions(folderData('/work/demo', []), true)).toBeNull();
  });

  test('a folder only its name matched, and an empty folder, stay', () => {
    fakeEnv.sessionListPrefs = { ...fakeEnv.sessionListPrefs, status: 'running' };
    expect(processProjectSessions(folderData('/work/demo', [sessionData('a')], { _projectMatchedOnly: true }), true)?.visible).toEqual([]);
    fakeEnv.reset();
    expect(processProjectSessions(folderData('/work/demo', []), true)?.filtered).toEqual([]);
  });

  test('a flat list names the folder of each row', () => {
    const project = folderData('__flat__', [sessionData('a'), sessionData('b')], { folderLabels: new Map([['a', 'work/demo']]) });
    const elements = (processProjectSessions(project, true)?.visible ?? []).map((item) => item.element);
    const labels = elements.map((element) => (element.kind === 'session' ? element.folderLabel : null));
    expect(labels.toSorted((x, y) => String(x).localeCompare(String(y)))).toEqual(['', 'work/demo']);
  });
});

describe('hydrate and rowsOf', () => {
  test('a session element makes its row, and a slug element its group', () => {
    const session = sessionData('a', { slug: 'g' });
    const row = hydrate({ id: 'si-a', kind: 'session', session, folderLabel: 'work/demo' });
    expect(row.kind === 'session' && row.folderLabel).toBe('work/demo');
    expect(rowsOf(row).map((r) => r.id)).toEqual(['si-a']);
    const element: ItemElement = { id: 'slug-g', kind: 'slug', slug: 'g', sessions: [session, sessionData('b', { slug: 'g' })], labelOf: () => 'label' };
    const group = hydrate(element);
    expect(group.kind).toBe('slug');
    expect(rowsOf(group).map((r) => r.id)).toEqual(['si-a', 'si-b']);
  });
});

describe('sessionRow', () => {
  test('a plain session', () => {
    const row = sessionRow(sessionData('a', { modified: '2026-06-15T11:00:00.000Z', messageCount: 12 }));
    expect(row).toMatchObject({
      kind: 'session',
      id: 'si-a',
      sessionId: 'a',
      className: 'session-item',
      active: false,
      folderLabel: '',
      title: 'Summary of a',
      starred: false,
      pinTitle: 'Pin session',
      pinColor: '',
      markTitle: 'Claude session',
      markIconHtml: harnessIcon('claude', 14),
      dotRunning: false,
      leaveOut: false,
      timeTitle: 'a',
      timeText: '1h ago · 12 msgs',
      scheduleChipHtml: null,
      launchChipHtml: null,
      archiveButton: true,
      archiveTitle: 'Archive',
      forkButton: true,
      unreadTitle: 'Mark as unread',
      dismissible: false,
      stopTitle: 'Stop session',
      owner: null,
      folder: null,
      middleClass: 'session-middle session-middle--bare',
    });
    expect(row.unreadIconHtml).toBe(ICONS.markUnread(14));
    expect(row.starHtml).toBe(starIconSvg(false));
    expect(row.ram).toEqual({ props: { className: 'session-ram', 'data-session-id': 'a' }, text: '' });
    expect(fakeEnv.sessionMemoryElement).toHaveBeenCalledWith('a');
    expect(fakeEnv.paintSessionMemory).toHaveBeenCalledOnce();
  });

  test('with the counter turned off in Settings, the time has no "msgs"', () => {
    fakeEnv.hideSidebarMessageCount = true;
    expect(sessionRow(sessionData('a', { modified: '2026-06-15T11:00:00.000Z', messageCount: 12 })).timeText).toBe('1h ago');
  });

  test('a time without a message count has no "msgs"', () => {
    expect(sessionRow(sessionData('a', { messageCount: 0 })).timeText).toBe('1h ago');
  });

  test('the name wins over the title, which wins over the summary, and tags are stripped', () => {
    expect(sessionRow(sessionData('a', { name: 'Named', aiTitle: 'Title' })).title).toBe('Named');
    expect(sessionRow(sessionData('a', { aiTitle: 'Title' })).title).toBe('Title');
    expect(sessionRow(sessionData('a', { summary: 'Fix <b>this</b>  now' })).title).toBe('Fix this now');
  });

  test('a terminal session', () => {
    const row = sessionRow(sessionData('t', { type: 'terminal' }));
    expect(row.className).toBe('session-item is-terminal');
    expect(row.markTitle).toBe('Terminal session');
    expect(row.markIconHtml).toBe(ICONS.terminal(14));
    expect(row.archiveButton).toBe(false);
    expect(row.forkButton).toBe(false);
  });

  test('another harness marks its row, and one that cannot fork has no fork button', () => {
    const row = sessionRow(sessionData('o', { runtime: 'opencode' }));
    expect(row.className).toBe('session-item is-opencode');
    expect(row.markTitle).toBe('OpenCode session');
    expect(row.forkButton).toBe(false);
    expect(sessionRow(sessionData('c', { runtime: 'claude' })).className).toBe('session-item');
  });

  test('every state of the session is a class of its row', () => {
    fakeEnv.activePtyIds.add('a');
    fakeEnv.attentionSessions.add('a');
    fakeEnv.responseReadySessions.add('a');
    fakeEnv.sessionBusyState.set('a', true);
    fakeEnv.sessionSubagentState = new Map([['a', true]]);
    setSessionAwaiting('a', { since: 1, until: 2, for: [] }, null);
    const row = sessionRow(sessionData('a', { archived: 1 }));
    setSessionAwaiting('a', null, null);
    expect(row.className).toBe('session-item archived-item has-running-pty needs-attention response-ready cli-busy subagent-busy session-awaiting');
    expect(row.dotRunning).toBe(true);
    expect(row.archiveTitle).toBe('Unarchive');
    expect(row.unreadTitle).toBe('Mark as read');
    expect(row.unreadIconHtml).toBe(ICONS.markRead(14));
  });

  test('a busy or subagent state that is off adds no class', () => {
    fakeEnv.sessionBusyState.set('a', false);
    fakeEnv.sessionSubagentState = new Map([['a', false]]);
    expect(sessionRow(sessionData('a')).className).toBe('session-item');
  });

  test('a pinned session shows a filled star in its own color', () => {
    const row = sessionRow(sessionData('a', { starred: true, starTint: 1 }));
    expect(row.starred).toBe(true);
    expect(row.pinTitle).toBe('Unpin session');
    expect(row.pinColor).toBe('#f59a4a');
    expect(row.starHtml).toBe(starIconSvg(true));
  });

  test('the middle line names the folder and the project, and makes room for the memory', () => {
    fakeEnv.projectForSession = () => ({ project: { name: 'Demo' } });
    fakeEnv.paintSessionMemory.mockImplementation((element) => {
      element.textContent = '2.1 GB';
      element.parentElement?.classList.add('has-ram');
    });
    const row = sessionRow(sessionData('a', { projectPath: '/work/demo' }), 'work/demo');
    expect(row.owner).toEqual({ name: 'Demo' });
    expect(row.folder).toEqual({ text: 'work/demo', title: '/work/demo' });
    expect(row.middleClass).toBe('session-middle has-ram');
    expect(row.ram.text).toBe('2.1 GB');
  });

  test('a folder label with no path titles itself, and no project gives no owner', () => {
    fakeEnv.projectForSession = () => null;
    const row = sessionRow({ sessionId: 'a', modified: '2026-06-15T11:00:00.000Z' }, 'label');
    expect(row.folder).toEqual({ text: 'label', title: 'label' });
    expect(row.owner).toBeNull();
    expect(row.middleClass).toBe('session-middle');
    fakeEnv.projectForSession = () => ({});
    expect(sessionRow(sessionData('b')).owner).toBeNull();
  });

  test('the chips: a scheduled session, a launch, a session to dismiss', () => {
    fakeEnv.scheduleChipHtml = (_session, options) => (options?.compact ? '<i>sched</i>' : '');
    fakeEnv.launchChipHtml = (session, index) => `<i>launch ${session.sessionId} ${String(index)}</i>`;
    fakeEnv.isDismissibleSession = (id) => id === 'a';
    const row = sessionRow(sessionData('a', { scheduleId: 'sch' }));
    expect(row.scheduleChipHtml).toBe('<i>sched</i>');
    expect(row.launchChipHtml).toBe('<i>launch a launch-index</i>');
    expect(row.dismissible).toBe(true);
    expect(row.stopTitle).toBe('Dismiss session');
    const plain = sessionRow(sessionData('b'));
    expect(plain.scheduleChipHtml).toBeNull();
    expect(plain.dismissible).toBe(false);
  });

  test('a launch chip that is empty is no chip, and a scheduled session without the helper has none', () => {
    fakeEnv.launchChipHtml = () => '';
    expect(sessionRow(sessionData('a', { scheduleId: 'sch' })).launchChipHtml).toBeNull();
    expect(sessionRow(sessionData('a', { scheduleId: 'sch' })).scheduleChipHtml).toBeNull();
  });

  test('while searching the row can be left out', () => {
    fakeEnv.searchMatchIds = new Set(['a']);
    expect(sessionRow(sessionData('a')).leaveOut).toBe(true);
  });
});

describe('slugGroup', () => {
  const sessions = () => [sessionData('old', { slug: 'g', modified: '2026-06-14T11:00:00.000Z', name: 'Older name' }), sessionData('new', { slug: 'g', modified: '2026-06-15T11:00:00.000Z', aiTitle: 'Newest title' })];

  test('a group of sessions none of which runs lists them all', () => {
    const group = slugGroup('g', sessions(), () => 'label');
    expect(group).toMatchObject({
      kind: 'slug',
      id: 'slug-g',
      expanded: false,
      hasPromoted: false,
      name: 'Newest title',
      hasRunning: false,
      countText: '2 sessions',
      timeText: '1h ago',
      folder: 'label',
      promoted: [],
      rest: [],
    });
    expect(group.all.map((row) => row.sessionId)).toEqual(['old', 'new']);
    expect(group.ordered).toBe(group.all);
  });

  test('a group with a running session puts the running rows first', () => {
    fakeEnv.activePtyIds.add('new');
    fakeEnv.expandedSlugs.add('slug-g');
    const group = slugGroup('g', sessions());
    expect(group.expanded).toBe(true);
    expect(group.hasRunning).toBe(true);
    expect(group.hasPromoted).toBe(true);
    expect(group.promoted.map((row) => row.sessionId)).toEqual(['new']);
    expect(group.rest.map((row) => row.sessionId)).toEqual(['old']);
    expect(group.all).toEqual([]);
    expect(group.ordered.map((row) => row.sessionId)).toEqual(['new', 'old']);
    expect(group.folder).toBe('');
  });

  test('the name falls back to the summary and then to the slug', () => {
    expect(slugGroup('g', [sessionData('a', { slug: 'g' }), sessionData('b', { slug: 'g', modified: '2026-06-14T11:00:00.000Z' })]).name).toBe('Summary of a');
    expect(slugGroup('the-slug', [{ sessionId: 'a', modified: '2026-06-15T11:00:00.000Z' }]).name).toBe('the-slug');
  });
});

describe('stars', () => {
  test('the star is outlined, or filled when pinned', () => {
    expect(starIconSvg(false)).toContain('fill="none"');
    expect(starIconSvg(true, 20)).toContain('fill="currentColor"');
    expect(starIconSvg(true, 20)).toContain('width="20" height="20"');
  });

  test('only a pinned session has a color, its own tint or one from its id', () => {
    expect(sessionStarColor(null)).toBe('');
    expect(sessionStarColor(undefined)).toBe('');
    expect(sessionStarColor(sessionData('a'))).toBe('');
    expect(sessionStarColor(sessionData('a', { starred: 1, starTint: 0 }))).toBe('#f5be3c');
    expect(sessionStarColor(sessionData('a', { starred: 1 }))).toMatch(/^#[0-9a-f]{6}$/);
  });
});
