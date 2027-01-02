// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The side bar's groups, marks, "+ N older", folding, pins and clocks: its rows, and the bar on screen.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Project, Session, Track } from '@axiboard/shared/remote/dto';
import type { Folder } from '@axiboard/shared/session-rows';
import { App, createAppHosts } from '../../src/ui/app';
import type { LiveSessions } from '../../src/ui/live-sessions';
import { marksOf, PLAIN_VIEW, type SidebarView } from '../../src/ui/sidebar-marks';
import { foundRows, sidebarRows, type SidebarRow } from '../../src/ui/sidebar-model';
import { FOLDED, SIDE_GROUP } from '../../src/ui/sidebar-view';
import { VIEWS as SESSIONS } from '../../src/views/sessions/index';
import { draw } from '../support/harness';
import { createDemoLink } from '../support/demo-data';
import type { FakeLink } from '../support/fake-link';

const DAY = 86_400_000;
const ago = (days: number): string => new Date(Date.now() - days * DAY).toISOString();
const session = (sessionId: string, more: Partial<Session> = {}): Session => ({ sessionId, projectPath: '/work/p', name: sessionId, ...more });
const track = (id: string, name: string): Track => ({ id, name, status: 'active', cwd: null, cli: null, sessions: [] });
const schedule = { id: 's', name: 'N', prompt: '', projectId: 'p', trackId: null, cwd: null, every: 'day' as const, atHour: 9, atMinute: 0, weekday: null, cron: null, cli: null, enabled: true, lastRunAt: null };
const project: Project = { id: 'p', name: 'p', root: '/work/p', status: 'active', snoozedUntil: null, defaultCwd: null, folders: [], tracks: [track('t1', 'API')], schedules: [schedule], sessions: [] };
const live = { busy: false, attention: false, exited: false, starting: false };

const data = (sessions: Session[], more: Partial<LiveSessions> = {}): LiveSessions => {
  const folders: Folder[] = [{ folder: 'one', projectPath: '/work/p', sessions }];
  return { projects: [project], folders, live: {}, notices: { ready: new Set(), attention: new Set() }, confirmations: [], loading: false, error: null, reload: () => undefined, ...more };
};

const own = [session('ask', { projectId: 'p', trackId: 't1' }), session('run', { projectId: 'p', launchedBy: 'ask' }), session('done', { projectId: 'p' })];
const states = { ask: { ...live, attention: true }, run: live };
const titles = (rows: readonly SidebarRow[]): string[] => rows.filter((row) => row.heading).map((row) => row.title);
const grouped = (group: SidebarView['group'], view: Partial<SidebarView> = {}): string[] => titles(sidebarRows(data(own, { live: states }), new Set(), [], { ...PLAIN_VIEW, group, ...view }));

test('the sessions of a project group as the desktop drawers do', () => {
  assert.deepEqual(grouped('time'), ['Now', 'Today']);
  assert.deepEqual(grouped('track'), ['API', 'General']);
  assert.deepEqual(grouped('state'), ['Needs you', 'Open', 'Idle']);
  const pulls = { done: [{ url: 'u', repo: 'o/r', number: 3, title: '', isDraft: false, review: null, checks: null, state: 'OPEN' as const, readAt: 0 }] };
  assert.deepEqual(grouped('next', { pulls }), ['Needs you', 'In review', 'Idle']);
  assert.deepEqual(grouped('launcher'), ['ask and the sessions it started', 'Not started by a session']);
});

test('the rows say the pull request, the same-file warning, what is continued, the messages and the clocks', () => {
  const pulls = { done: [{ url: 'u', repo: 'o/r', number: 3, title: '', isDraft: false, review: null, checks: null, state: 'OPEN' as const, readAt: 0 }] };
  const sessions = [...own.slice(0, 2), session('done', { projectId: 'p', messageCount: 4 }), session('later', { projectId: 'p', archived: 1 })];
  const rows = sidebarRows(data(sessions), new Set(), [], { ...PLAIN_VIEW, pulls, conflicts: { done: [{}] }, continued: new Set(['done']), messages: true, schedules: new Map([['/work/q', 2]]) });
  const done = rows.find((row) => row.key === 'session:done');
  assert.deepEqual([done?.flags, done?.messages], ['↪ #3 ⇆', '4 msgs']);
  assert.equal(rows.find((row) => row.key === 'project:p')?.detail, '◷1');
  assert.equal(marksOf(session('x', { launchedFrom: 'An app' }), { context: undefined, root: undefined, branches: {}, launches: new Map(), continued: true }).flags, '↳');
});

test('a session started at this terminal is marked and grouped as one of the computer, one from elsewhere is not', () => {
  const sessions = [session('here', { projectId: 'p', origin: 'terminal' }), session('far', { projectId: 'p', origin: 'phone' })];
  const rows = sidebarRows(data(sessions), new Set(), [], PLAIN_VIEW);
  assert.deepEqual(
    rows.filter((row) => row.key.startsWith('session:')).map((row) => [row.title, row.flags]),
    [
      ['here', undefined],
      ['far', '↳'],
    ],
  );
  assert.deepEqual(
    titles(sidebarRows(data(sessions), new Set(), [], { ...PLAIN_VIEW, group: 'launcher' })).toSorted((a, b) => a.localeCompare(b)),
    ['Not started by a session', 'Started from the phone'],
  );
});

const many = Array.from({ length: 7 }, (_, at) => session(`n${at}`, { projectId: 'p', modified: new Date(Date.now() - (at + 1) * 1000).toISOString() }));
const stale = [session('free', { projectPath: '/work/q', modified: ago(30) }), session('kept', { projectPath: '/work/q', modified: ago(30), starred: 1 }), session('aside', { projectPath: '/work/q', modified: ago(30) })];

test('"+ N older" shows the older ones once asked, and a stale folder starts folded', () => {
  const all = data([...many, session('old', { projectId: 'p', modified: ago(30), archived: 1 }), ...stale], { projects: [project] });
  const byState: SidebarView = { ...PLAIN_VIEW, group: 'state', later: new Set(['aside']) };
  const rows = sidebarRows(all, new Set(), [], byState);
  const older = rows.find((row) => row.key === 'older:project:p');
  assert.deepEqual([older?.title, older?.enter, older?.head, older?.target.focusOn?.['older']], ['+ 3 older', 'older', 'project:p', 'n5\nn6']);
  assert.ok(!rows.some((row) => row.key === 'session:n5'));
  const open = sidebarRows(all, new Set(), [], { ...byState, older: new Set(['project:p']) });
  assert.equal(open.find((row) => row.key === 'older:project:p')?.title, '- hide older');
  assert.ok(open.some((row) => row.key === 'session:n5'));
  const folder = rows.find((row) => row.key === 'folder:/work/q');
  assert.deepEqual([folder?.folded, folder?.title], [true, 'work/q']);
  assert.ok(rows.some((row) => row.key === 'later:others'));
  const opened = sidebarRows(all, new Set(), [], { ...byState, folded: new Set(['+folder:/work/q']) });
  assert.ok(opened.some((row) => row.key === 'session:free'));
  const closed = sidebarRows(all, new Set(), [], { ...byState, folded: new Set(['folder:/work/q']) });
  assert.ok(!closed.some((row) => row.key === 'session:free'));
});

test('where nothing was used lately a project still shows no more than the setting says, and headings stay apart', () => {
  const old = Array.from({ length: 8 }, (_, at) => session(`o${at}`, { projectId: 'p', modified: ago(20 + at) }));
  const rows = sidebarRows(data(old), new Set(), [], { ...PLAIN_VIEW, group: 'state' });
  assert.equal(rows.find((row) => row.key === 'older:project:p')?.title, '+ 3 older');
  assert.equal(rows.filter((row) => row.key.startsWith('session:')).length, 5);
  const open = sidebarRows(data(old), new Set(), [], { ...PLAIN_VIEW, group: 'state', older: new Set(['project:p']) });
  assert.equal(new Set(open.map((row) => row.key)).size, open.length);
  assert.deepEqual(titles(open), ['Idle', 'Idle']);
});

const PINS = [
  { sessionId: 'a', name: 'First pin', projectId: 'harbor', projectPath: '/work/harbor-app', starred: 1, pinRank: 0 },
  { sessionId: 'b', name: 'Second pin', projectId: 'harbor', projectPath: '/work/harbor-app', starred: 1, pinRank: 1 },
  { sessionId: 'c', name: 'Old one', projectId: 'harbor', projectPath: '/work/harbor-app', modified: ago(30) },
  { sessionId: 'n', name: 'New one', projectId: 'harbor', projectPath: '/work/harbor-app' },
  { sessionId: 'l', name: 'Loose end', projectPath: '/work/loose' },
];

function engine(): FakeLink {
  const link = createDemoLink();
  link.answer('get-projects', [{ folder: 'f', projectPath: '/work/harbor-app', sessions: PINS }]);
  link.answer('get-session-states', []);
  link.answer('get-sessions-later', { isOn: false, bySession: {} });
  link.answer('get-session-pull-requests', { bySession: {} });
  link.answer('list-schedules', [
    { enabled: true, cwd: '/work/loose', projectId: null },
    { enabled: false, cwd: '/work/loose' },
    { enabled: true, projectId: 'harbor' },
  ]);
  link.answer('set-pinned-order', null);
  link.answer('archive-session', null);
  return link;
}

async function open(link: FakeLink, width = 140) {
  const hosts = createAppHosts(SESSIONS);
  const screen = await draw(<App link={link} views={SESSIONS} hosts={hosts} quit={() => undefined} />, { width, height: 30 });
  const title = (): string | undefined => hosts.dialogs.asked.get()[0]?.title;
  /** A yes, or the id picked; null leaves the dialog. */
  const reply = (value: string | boolean | null): Promise<void> =>
    screen.run(() => {
      const [asked] = hosts.dialogs.asked.get();
      if (asked?.kind === 'confirm') asked.answer(value === true);
      else if (asked?.kind === 'pick') asked.answer(typeof value === 'string' ? value : null);
    });
  return { ...screen, hosts, title, reply };
}

test('the side bar moves a pin, folds what it is under, shows the older ones and groups as chosen', async () => {
  const link = engine();
  const shell = await open(link);
  assert.match(await shell.frame(), /Pinned[\s\S]*First pin[\s\S]*Second pin[\s\S]*\+ 1 older[\s\S]*Other sessions[\s\S]*work\/loose.*◷1/);
  // The project, then its first pin.
  await shell.press('down', 'down', 'shift+down');
  assert.deepEqual(link.callsOf('set-pinned-order'), [[['b', 'a']]]);
  await shell.press('down', 'shift+up');
  assert.equal(link.callsOf('set-pinned-order').length, 2);
  await shell.click('+ 1 older');
  assert.match(await shell.frame(), /- hide older[\s\S]*Old one/);
  await shell.click('- hide older');
  assert.doesNotMatch(await shell.frame(), /Old one/);
  await shell.rightClick('+ 1 older');
  assert.equal(shell.title(), 'Archive all 1 older session?');
  await shell.reply(true);
  assert.deepEqual(link.callsOf('archive-session'), [['c', 1]]);
  await shell.click('work/loose');
  assert.doesNotMatch(await shell.frame(), /Loose end/);
  assert.deepEqual(shell.hosts.preferences.get(FOLDED), ['folder:/work/loose']);
  await shell.press('right');
  assert.deepEqual(shell.hosts.preferences.get(FOLDED), ['+folder:/work/loose']);
  await shell.rightClick('work/loose');
  assert.equal(shell.title(), 'work/loose');
  await shell.reply(null);
  await shell.click('Other sessions');
  assert.doesNotMatch(await shell.frame(), /work\/loose/);
  await shell.press('right');
  // A heading takes no click.
  await shell.click('Pinned');
  await shell.press('v');
  assert.equal(shell.title(), 'Group sessions by');
  await shell.reply('state');
  assert.equal(shell.hosts.preferences.get(SIDE_GROUP), 'state');
  assert.match(await shell.frame(), /Idle[\s\S]*New one/);
  await shell.run(() =>
    shell.hosts.commands.offered
      .get()
      .flat()
      .find((command) => command.id === 'sidebar-group')
      ?.run(),
  );
  await shell.reply(null);
  assert.equal(shell.hosts.preferences.get(SIDE_GROUP), 'state');
  await shell.destroy();
});

test('an engine with no schedules and no pull requests shows the rows without them', async () => {
  const full = engine();
  const link: FakeLink = { ...full, has: (method) => method !== 'list-schedules' && method !== 'get-session-pull-requests' };
  const shell = await open(link);
  const frame = await shell.frame();
  assert.match(frame, /work\/loose/);
  assert.doesNotMatch(frame, /◷/);
  await shell.destroy();
});

test('the filter looks in what is folded or older, and shows each match under its own heads', async () => {
  // Narrow: the side bar alone is on screen.
  const shell = await open(engine(), 90);
  await shell.click('work/loose');
  await shell.click('Other sessions');
  assert.doesNotMatch(await shell.frame(), /Loose end|Old one/);
  await shell.press('/');
  await shell.type('old');
  const older = await shell.frame();
  assert.match(older, /harbor-app[\s\S]*Old one/);
  assert.doesNotMatch(older, /\d older|First pin|work\/loose/);
  await shell.press('escape');
  await shell.press('/');
  await shell.type('Loose');
  assert.match(await shell.frame(), /Other sessions[\s\S]*work\/loose[\s\S]*Loose end/);
  // With no row left under the cursor, it names nothing.
  await shell.type('-nowhere');
  assert.doesNotMatch(await shell.frame(), /Loose end/);
  await shell.destroy();
});

test('a session of no project of its own stands with the project whose folder holds it, and one message is one msg', () => {
  const held = [session('deep', { projectPath: '/work/p/sub', messageCount: 1 }), session('away', { projectPath: '/work/q' })];
  const rows = sidebarRows(data(held), new Set(), [], { ...PLAIN_VIEW, messages: true });
  const keys = rows.map((row) => row.key);
  assert.ok(keys.indexOf('session:deep') < keys.indexOf('others'));
  assert.ok(keys.indexOf('session:away') > keys.indexOf('others'));
  assert.equal(rows.find((row) => row.key === 'session:deep')?.messages, '1 msg');
});

test('a match set aside stands under "Later", not under the group before it', () => {
  const sessions = [session('open', { projectId: 'p' }), session('aside', { projectId: 'p' }), session('loose', { projectPath: '/work/q' }), session('put', { projectPath: '/work/q' })];
  const rows = sidebarRows(data(sessions), new Set(), [], { ...PLAIN_VIEW, group: 'state', later: new Set(['aside', 'put']), all: true });
  const matches = new Set(rows.filter((row) => row.key === 'session:aside' || row.key === 'session:put'));
  assert.deepEqual(
    foundRows(rows, matches).map((row) => row.key),
    ['project:p', 'later:project:p', 'session:aside', 'others', 'later:others', 'session:put'],
  );
});
