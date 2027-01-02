// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The status bar, the session's header and the side bar's marks: what they say, and what stays where it is narrow.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Project, Session } from '@axiboard/shared/remote/dto';
import type { Folder } from '@axiboard/shared/session-rows';
import { quotaGroup } from '@axiboard/shared/quota-bars';
import { resourceStatus } from '@axiboard/shared/usage-chart';
import { sameAs } from '../../src/ui/commands';
import { fitParts, lineWidth } from '../../src/ui/fit-parts';
import { fitStatus, hintsOf, wrapHints, type Hint } from '../../src/ui/key-store';
import type { LiveSessions } from '../../src/ui/live-sessions';
import { asPrefix, prefixRefusal } from '../../src/ui/prefix';
import { steppedTo, openRows } from '../../src/ui/session-steps';
import { contextMark, createOrder, marksOf, PLAIN_VIEW, type SidebarView } from '../../src/ui/sidebar-marks';
import { sidebarRows } from '../../src/ui/sidebar-model';
import { clampWidth } from '../../src/ui/sidebar-size';
import { statusParts, type Figures } from '../../src/ui/status-model';
import { headerParts, type HeaderFacts } from '../../src/views/sessions/header-model';
import { assertInOrder } from '../support/in-order';

const part = (id: string, text: string, keep: number, short?: string) => ({ id, text, keep, short });

test('a line shows every part where there is room, else the short words, then what matters most', () => {
  const parts = [part('a', 'aaaaaaaa', 2, 'aa'), part('b', 'bbbb', 9), part('c', 'cccccc', 1)];
  const said = (room: number): string =>
    fitParts(parts, room, 1)
      .map(({ text }) => text)
      .join('|');
  assert.equal(said(40), 'aaaaaaaa|bbbb|cccccc');
  assert.equal(said(19), 'aaaaaaaa|bbbb|cccccc'.replace('aaaaaaaa', 'aa'));
  assert.equal(said(8), 'aa|bbbb');
  assert.equal(said(4), 'bbbb');
  assert.equal(said(1), '');
  assert.equal(lineWidth([]), 0);
});

const hint = (keys: string, label: string): Hint => ({ keys, label });

test('the keys that do not fit keep the ways out first, and after the prefix they take more lines', () => {
  const hints = [hint('↑↓', 'move'), hint('enter', 'open'), hint('←', 'list'), hint('esc', 'back')];
  assert.deepEqual(fitStatus(hints, 100), hints);
  assert.deepEqual(
    fitStatus(hints, 28).map(({ label }) => label),
    ['back', 'list', ''],
  );
  assert.deepEqual(
    wrapHints(hints, 25).map((line) => line.map(({ label }) => label)),
    [
      ['move', 'open'],
      ['list', 'back'],
    ],
  );
  assert.deepEqual(wrapHints([hint('long', 'a very long name')], 5).length, 1);
});

test('what a page is for is the last to be left out of a short line', () => {
  const bindings = [
    { key: 'escape', label: 'close setup', run: () => undefined },
    { key: 't', label: 'turn on', lead: true, run: () => undefined },
    { key: 'tab', label: 'skip', lead: true, run: () => undefined },
  ];
  assert.deepEqual(
    fitStatus(hintsOf([bindings]), 26).map(({ label }) => label),
    ['turn on', 'skip', ''],
  );
});

test('a key that a terminal sends as another is refused, with the reason', () => {
  assert.equal(sameAs('ctrl+h'), 'Most terminals cannot tell ctrl+h from backspace');
  assert.equal(sameAs('ctrl+i'), 'Most terminals cannot tell ctrl+i from tab');
  assert.equal(sameAs('ctrl+j'), 'Most terminals cannot tell ctrl+j from enter');
  assert.equal(sameAs('ctrl+m'), 'Most terminals cannot tell ctrl+m from enter');
  assert.equal(sameAs('alt+h'), null);
  assert.deepEqual([asPrefix('ctrl+m'), asPrefix('ctrl+[')], [null, null]);
});

const claude = quotaGroup(
  'Claude',
  {
    limits: [
      { kind: 'session', percent: 85, reset: '7pm (CEST)' },
      { kind: 'weekly_all', percent: 62 },
    ],
  },
  'Work',
);
const figures: Figures = {
  counts: { running: 2, sessions: [{}, {}, { archived: 1 }], folders: 1, projects: 2 },
  resources: resourceStatus(null),
  quotas: claude ? [claude] : [],
  unread: 'Claude (Home) n/a',
  activity: 'Indexing the sessions of every folder',
  phone: null,
};

test('the status bar says the desktop figures, each limit with its reset', () => {
  const line = statusParts(figures)
    .map(({ text }) => text)
    .join(' · ');
  assertInOrder(line, '2/3 sessions', '1 folder', '2 projects', 'Claude (Work) 5h', '85% !', '↻ 7pm', 'Week', '62%', 'Claude (Home) n/a', 'Indexing');
  assert.ok(!line.includes('CEST'));
  const narrow = fitParts(statusParts(figures), 60)
    .map(({ text }) => text)
    .join(' · ');
  assertInOrder(narrow, '5h 85%', 'Indexing the sessions');
  assert.ok(!narrow.includes('folder'));
  assert.deepEqual(statusParts({ ...figures, counts: null, quotas: [], unread: '', activity: '' }), []);
});

test('a limit read at a known time says its reset alone, and after its bars when it was read', () => {
  const read = quotaGroup('Codex', { limits: [{ kind: 'session', percent: 10, reset: '5pm' }], readAt: new Date(2026, 0, 1, 14, 5).getTime() });
  const parts = statusParts({ ...figures, counts: null, quotas: read ? [read] : [], unread: '', activity: '' });
  assert.match(parts.map(({ text }) => text).join(' · '), /↻ 5pm · read at 14:05$/);
  // Where the line is short, the time goes first: Stats says it too.
  assert.ok(fitParts(parts, 20).every(({ id }) => id !== 'quota-read:Codex'));
});

test('phone access is marked while it is on, with the devices connected of those paired', () => {
  const said = (phone: Figures['phone']) => statusParts({ ...figures, counts: null, quotas: [], unread: '', activity: '', phone }).map(({ text, tone, opens }) => [text, tone, opens]);
  assert.deepEqual(said({ failed: false, connected: 2, paired: 3 }), [['phone 2/3', 'ok', 'access.phone']]);
  assert.deepEqual(said({ failed: false, connected: 0, paired: 1 }), [['phone 0/1', 'muted', 'access.phone']]);
  assert.deepEqual(said({ failed: false, connected: 0, paired: 0 }), [['phone on', 'muted', 'access.phone']]);
  assert.deepEqual(said({ failed: true, connected: 0, paired: 1 }), [['phone access failed', 'danger', 'access.phone']]);
});

test('a full disk and full memory are said with a sign, and open the Task Manager', () => {
  const full = { ram: 'RAM 1 / 35 / 36 GB', disk: 'Disk 90 / 100 GB', title: '', ramLevel: 'high' as const, diskLevel: 'mid' as const };
  const parts = statusParts({ ...figures, counts: null, quotas: [], unread: '', activity: '', resources: full });
  assert.deepEqual(
    parts.map(({ text, tone, opens }) => [text, tone, opens]),
    [
      ['RAM 1 / 35 / 36 GB !!', 'danger', 'processes.processes'],
      ['Disk 90 / 100 GB !', 'warning', 'processes.processes'],
    ],
  );
  assert.equal(parts[0]?.short, 'RAM 1/35/36 GB !!');
});

const facts: HeaderFacts = { mark: '●', tone: 'ok', words: 'working', agent: 'Reviewer', name: 'Add the tide table of the northern harbour', cli: 'Claude', project: 'harbor-app', branch: 'feat/tides', context: { tokens: 142_000, window: 258_000 } };

test("the header says the session's facts in the desktop's order, and cuts the least first", () => {
  const said = (room: number, of = facts): string =>
    headerParts(of, room)
      .map(({ text }) => text)
      .join(' · ');
  // The desktop's order: the agent, the name, the CLI and the context; the state at the end.
  assertInOrder(said(140), '◇ Reviewer', facts.name, 'Claude', '142k 55% ', 'harbor-app', '⎇ feat/tides', '● working');
  const narrow = said(76);
  assert.ok(Array.from(narrow).length <= 76, narrow);
  // The bar stays where the count of tokens goes.
  assertInOrder(narrow, 'Add the tide', '55% ███', '●');
  assert.ok(!narrow.includes('feat/tides') && !narrow.includes('142k') && !narrow.includes('working'), narrow);
  // A long branch is cut before anything goes.
  const cutShort = said(76, { ...facts, agent: undefined, name: 'Short', branch: 'feature/a-very-long-branch-name' });
  assert.ok(cutShort.includes('⎇ feature/') && cutShort.includes('…') && !cutShort.includes('branch-name'), cutShort);
  assert.match(said(80, { ...facts, context: { tokens: 900, window: null }, agent: undefined, branch: undefined, cli: undefined, project: undefined }), /900 ctx/);
  assert.equal(said(30, { ...facts, name: 'Short', context: undefined, agent: undefined, branch: undefined, cli: undefined, project: undefined }), 'Short · ● working');
});

test('the context warns near its end, and is a count while its window is not known', () => {
  assert.deepEqual(contextMark({ tokens: 10, window: 100 }), { text: '10%', tone: 'muted' });
  assert.deepEqual(contextMark({ tokens: 80, window: 100 }), { text: '80%', tone: 'warning' });
  assert.deepEqual(contextMark({ tokens: 95, window: 100 }), { text: '95%', tone: 'danger' });
  assert.deepEqual(contextMark({ tokens: 142_000, window: null }), { text: '142k', tone: 'muted' });
});

const session = (sessionId: string, more: Partial<Session> = {}): Session => ({ sessionId, projectPath: '/work/p', name: sessionId, ...more });

test("a row has its pin's colour, its marks, and its branch when it works elsewhere than the root", () => {
  const launches = new Map([
    ['b', session('b')],
    ['child', session('child', { launchedBy: 'b' })],
  ]);
  const marked = marksOf(session('a', { starred: 1, starTint: 0, agentName: 'Reviewer', scheduleId: 'task', launchedBy: 'b', projectPath: '/work/p.tree' }), { context: undefined, root: '/work/p', branches: { '/work/p.tree': 'feat/x' }, launches });
  assert.match(marked.pin ?? '', /^#/);
  assert.deepEqual([marked.flags, marked.branch, marked.context], ['◇◷↳', 'feat/x', undefined]);
  const plain = marksOf(session('a'), { context: { tokens: 1, window: 100 }, root: '/work/p', branches: {}, launches });
  assert.deepEqual([plain.pin, plain.flags, plain.branch, plain.context?.text], [undefined, undefined, undefined, '1%']);
  const nowhere = { context: undefined, root: undefined, branches: {}, launches };
  assert.equal(marksOf(session('a', { origin: 'phone' }), nowhere).flags, '↳');
  assert.equal(marksOf(session('a', { launchedFrom: 'An app' }), nowhere).flags, '↳');
  // One that started others says how many; one whose starter is not listed says nothing, as on the desktop.
  assert.equal(marksOf(session('b'), nowhere).flags, '⇢ 1');
  assert.equal(marksOf(session('a', { launchedBy: 'gone' }), nowhere).flags, undefined);
});

test('rows keep their places, and new ones go on top', () => {
  const order = createOrder();
  const ids = (list: Session[]): string[] => order(list).map(({ sessionId }) => sessionId);
  assert.deepEqual(ids([session('a'), session('b')]), ['a', 'b']);
  assert.deepEqual(ids([session('b'), session('c'), session('a')]), ['c', 'a', 'b']);
  assert.deepEqual(ids([session('b'), session('a')]), ['a', 'b']);
});

const project = (id: string): Project => ({ id, name: id, root: `/work/${id}`, status: 'active', snoozedUntil: null, defaultCwd: null, folders: [], tracks: [], schedules: [], sessions: [] });
const live = { busy: false, attention: false, exited: false, starting: false };
const folders: Folder[] = [{ folder: 'one', projectPath: '/work/p', sessions: [session('old', { projectId: 'p' }), session('pin', { projectId: 'p', starred: 1, pinRank: 1 }), session('aside', { projectId: 'p' }), session('free', { projectPath: '/work/out' })] }];
const data: LiveSessions = { projects: [project('p')], folders, live: { pin: live, old: live, free: live }, notices: { ready: new Set(), attention: new Set() }, confirmations: [], loading: false, error: null, reload: () => undefined };
const view: SidebarView = { ...PLAIN_VIEW, later: new Set(['aside']), unread: 3 };

test('the side bar puts the pinned first and what is set aside last, counts what runs, and folds a project', () => {
  const rows = sidebarRows(data, new Set(), [], view);
  assert.deepEqual(
    rows.map(({ key }) => key),
    ['app', 'notifications', 'project:p', 'head:project:p:pinned', 'session:pin', 'head:project:p:now', 'session:old', 'later:project:p', 'session:aside', 'others', 'folder:/work/out', 'session:free'],
  );
  assert.deepEqual([rows[0]?.detail, rows[1]?.detail, rows[2]?.detail], ['3 running', '3 unread', '▶2']);
  const folded = sidebarRows(data, new Set(), [], { ...view, folded: new Set(['p', 'others']) });
  assert.deepEqual([folded[2]?.mark, folded[3]?.key, folded.length], ['▹', 'others', 4]);
});

test('a row says the context of a session that runs, and of no ended one', () => {
  const context = { tokens: 55, window: 100 };
  const said = (exited: boolean): string | undefined => sidebarRows({ ...data, live: { pin: { ...live, exited, context } } }).find((row) => row.key === 'session:pin')?.context?.text;
  assert.deepEqual([said(false), said(true)], ['55%', undefined]);
});

test('the next and the previous session are the open ones of the side bar, around, folded away or not', () => {
  const rows = openRows(data, { ...view, folded: new Set(['p']) });
  assert.deepEqual(
    rows.map(({ target }) => target.sessionId),
    ['pin', 'old', 'free'],
  );
  assert.equal(steppedTo(rows, 'free', 1)?.target.sessionId, 'pin');
  assert.equal(steppedTo(rows, 'pin', -1)?.target.sessionId, 'free');
  assert.equal(steppedTo(rows, 'gone', 1)?.target.sessionId, 'pin');
  assert.equal(steppedTo([], 'gone', 1), undefined);
});

test('the side bar is never narrower than it reads, nor over half of the screen', () => {
  assert.deepEqual([clampWidth(5, 200), clampWidth(45, 200), clampWidth(90, 200), clampWidth(90, 80), clampWidth(30, 20)], [20, 45, 60, 40, 20]);
});

test('the version that runs is the first to go where the line is short, and leads to Settings', () => {
  const parts = statusParts({ ...figures, counts: null, quotas: [], unread: '', activity: '', version: '4.5.6' });
  assert.deepEqual(
    parts.map(({ text, keep, opens }) => [text, keep, opens]),
    [['v4.5.6', 5, 'settings.settings']],
  );
});

test('a key the programs of a terminal need is no prefix, with the reason', () => {
  for (const key of ['ctrl+c', 'ctrl+d', 'ctrl+z', 'ctrl+s', 'ctrl+q', 'ctrl+3', 'ctrl+8', 'ctrl+m', 'ctrl+j', 'ctrl+i', 'ctrl+h', 'ctrl+[']) {
    assert.equal(asPrefix(key), null, key);
    assert.match(String(prefixRefusal(key)), /ctrl\+/, key);
  }
  assert.equal(prefixRefusal('ctrl+c'), 'ctrl+c cannot be the prefix: the programs in a terminal need it to be interrupted');
  assert.equal(prefixRefusal('ctrl+m'), 'Most terminals cannot tell ctrl+m from enter');
  assert.deepEqual([prefixRefusal('ctrl+a'), asPrefix('Ctrl+A'), asPrefix('alt+c')], [null, 'ctrl+a', 'alt+c']);
});
