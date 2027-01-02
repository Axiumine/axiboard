// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The shell's lines and side bar with sessions in it: the status bar, the session's header, the keys that step through the
// sessions, and the side bar's marks, folding and width.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { RemoteMethod } from '@axiboard/shared/remote/contract';
import type { ViewDefinition } from '../../src/ui/contract';
import { App, createAppHosts } from '../../src/ui/app';
import { SIDEBAR_HIDDEN, SIDEBAR_WIDTH } from '../../src/ui/sidebar-size';
import { FOLDED } from '../../src/ui/sidebar-view';
import { VIEWS as SESSIONS } from '../../src/views/sessions/index';
import { VIEWS as SHORTCUTS } from '../../src/views/shortcuts/index';
import { VIEWS as TERMINAL } from '../../src/views/terminal/index';
import { createDemoLink } from '../support/demo-data';
import type { FakeLink } from '../support/fake-link';
import { draw } from '../support/harness';
import { assertInOrder } from '../support/in-order';

const stub = (id: string, needs?: string): ViewDefinition => ({ id, title: id, scope: 'app', component: () => <text>{`[${id}]`}</text>, ...(needs ? { needs } : {}) });

const VIEWS = [...TERMINAL, ...SESSIONS, stub('processes.processes'), stub('usage.main'), stub('alerts.notifications', 'get-notifications')];

const GB = 1024 ** 3;
const ROOT = '/work/harbor-app';
const session = (sessionId: string, name: string, more: object = {}) => ({ sessionId, name, projectId: 'harbor', projectPath: ROOT, runtime: 'claude', ...more });
const TREE = '/work/harbor-tree';
const FOLDERS = [
  { folder: '-work-harbor-app', projectPath: ROOT, sessions: [session('s1', 'Add the tide table', { starred: 1, starTint: 0 }), session('s2', 'Fix the map zoom', { runtime: 'codex', agentName: 'Reviewer' }), session('t1', 'Shell', { type: 'terminal' })] },
  { folder: '-work-harbor-tree', projectPath: TREE, sessions: [session('s4', 'Tide branch', { projectPath: TREE })] },
];
const ACCOUNT = (id: string, label: string) => ({ id, label, dir: `/home/demo/${id}`, signedIn: true });
// A project as the engine gives it, with its lists: its menu reads them.
const project = (id: string, name: string) => ({ id, name, root: `/work/${name}`, status: 'active', snoozedUntil: null, defaultCwd: null, folders: [], tracks: [], schedules: [], sessions: [] });
const PROJECTS = [{ ...project('harbor', 'harbor-app'), starred: true }, project('notes', 'field-notes')];

function engine(): FakeLink {
  const link = createDemoLink();
  link.answer('get-project-tree', { projects: PROJECTS });
  link.answer('get-projects', FOLDERS);
  link.answer('get-session-states', [{ sessionId: 's1', busy: true, context: { tokens: 142_000, window: 258_000 } }, { sessionId: 's2' }]);
  link.answer('get-process-usage', { totalMemBytes: 36 * GB, usedMemBytes: 20 * GB, owners: [], disks: [{ name: 'main', totalBytes: 100 * GB, freeBytes: 50 * GB }], platform: 'linux' });
  link.answer('get-claude-accounts', { accounts: [ACCOUNT('a', 'Work')], current: 'a', pending: false });
  link.answer('get-usage', { limits: [{ kind: 'session', label: 'Current session', percent: 42, reset: '7pm (CEST)' }] });
  link.answer('get-codex-usage', { limits: [{ short: '5h', label: '5 hours', percent: 10 }] });
  link.answer('get-folder-git-status', { git: true, branch: 'main' });
  link.answer('get-sessions-later', { isOn: false, bySession: {} });
  link.answer('get-session-pull-requests', { bySession: {} });
  link.answer('get-changed-sessions', []);
  link.answer('get-notifications', { items: [], counts: { unread: 2, read: 0, archived: 0 }, more: false });
  link.answer('get-session-launch', { options: { model: 'opus', projectId: 'other' } });
  link.answer('launch-session', { sessionId: 'n1' });
  link.answer('get-project-vcs', { git: true });
  return link;
}

async function open(link: FakeLink, width = 140, height = 30, views = VIEWS) {
  const hosts = createAppHosts(views);
  const screen = await draw(<App link={link} views={views} hosts={hosts} quit={() => undefined} />, { width, height });
  const front = (): string | undefined => hosts.navigation.places.get().top.target.sessionId;
  const lineWith = async (text: string): Promise<string> => (await screen.frame()).split('\n').find((line) => line.includes(text)) ?? '';
  // The session's header without the side bar beside it.
  const header = async (): Promise<string> => (await lineWith('⋯')).slice(32);
  return { ...screen, hosts, front, lineWith, header };
}

test('the status bar counts the sessions and shows memory, disk and each limit with its reset', async () => {
  const shell = await open(engine());
  assertInOrder(await shell.lineWith('Claude 5h'), '2/4 sessions', '2 folders', '2 projects', 'RAM', '36 GB', 'Disk 50 / 100 GB', 'Claude 5h', '42%', '↻ 7pm', 'Codex 5h', '10%');
  await shell.click('Claude 5h');
  assert.match(await shell.frame(), /\[usage\.main]/);
  await shell.click('RAM ');
  assert.match(await shell.frame(), /\[processes\.processes]/);
  // A part that opens nothing does nothing.
  await shell.click('2/4 sessions');
  assert.match(await shell.frame(), /\[processes\.processes]/);
  await shell.destroy();
});

test('what the app is doing shows in the status bar, and what is done goes after a moment', async () => {
  const link = engine();
  const shell = await open(link);
  await shell.run(() => link.emit('status-update', 'Indexing', 'info'));
  assert.match(await shell.frame(), /Indexing/);
  await shell.run(() => link.emit('status-update', 7, 'done'));
  assert.doesNotMatch(await shell.frame(), /Indexing/);
  await shell.run(() => link.emit('status-update', 'Indexed', 'done'));
  assert.match(await shell.frame(), /Indexed/);
  await shell.run(() => new Promise((done) => setTimeout(done, 3100)));
  assert.doesNotMatch(await shell.frame(), /Indexed/);
  await shell.destroy();
});

test('phone access shows in the status bar, with the devices connected as the engine says they change', async () => {
  const link = engine();
  const status = { enabled: true, running: true, port: 7210, paired: 2, clients: [] };
  link.answer('remote-access-status', status);
  const shell = await open(link, 200, 30, [...VIEWS, stub('access.phone')]);
  const bar = (): Promise<string> => shell.lineWith('Claude 5h');
  assert.match(await bar(), /phone 0\/2/);
  // The same phone twice is one device.
  await shell.run(() => link.emit('remote-access-status', { ...status, clients: [{ id: 'one' }, { id: 'one' }] }));
  assert.match(await bar(), /phone 1\/2/);
  await shell.run(() => link.emit('remote-access-status', { ...status, running: false, error: 'the port is already in use' }));
  assert.match(await bar(), /phone access failed/);
  // Not yet listening, and off: no mark.
  await shell.run(() => link.emit('remote-access-status', { ...status, running: false }));
  assert.doesNotMatch(await bar(), /phone/);
  await shell.run(() => link.emit('remote-access-status', { ...status, enabled: false }));
  assert.doesNotMatch(await bar(), /phone/);
  await shell.run(() => link.emit('remote-access-status', status));
  await shell.click('phone 0/2');
  assert.equal(shell.hosts.navigation.places.get().top.viewId, 'access.phone');
  await shell.destroy();
});

test('with more accounts the limits are of the one of the session in front, and say why when they cannot', async () => {
  const link = engine();
  const accounts = [ACCOUNT('a', 'Work'), ACCOUNT('b', 'Home')];
  link.answer('get-claude-accounts', (id: unknown) => ({ accounts, current: id === 's2' ? 'b' : 'a', pending: id === 't1' }));
  link.answer('get-usage', (account: unknown) => (account === 'b' ? { _error: true } : { limits: [{ kind: 'session', percent: 42 }] }));
  const shell = await open(link);
  assert.match(await shell.frame(), /Claude \(Work\) 5h/);
  // The agent's name takes its part of the row: the title is cut.
  await shell.click('Fix the map zo');
  assert.match(await shell.frame(), /Claude \(Home\) n\/a/);
  await shell.run(() => shell.hosts.navigation.navigation.open('terminal.live', { sessionId: 't1' }));
  assert.doesNotMatch(await shell.frame(), /Claude \(/);
  // An account that is not listed, with nothing to show and nothing gone wrong.
  link.answer('get-claude-accounts', { accounts, current: 'c', pending: false });
  link.answer('get-usage', {});
  await shell.run(() => shell.hosts.navigation.navigation.open('terminal.live', { sessionId: 's1' }));
  assert.doesNotMatch(await shell.frame(), /Claude \(|n\/a/);
  // Zoomed, the view has the status bar's line too.
  await shell.press('ctrl+]', 'z');
  assert.doesNotMatch(await shell.frame(), /Codex 5h/);
  await shell.destroy();
});

test('an engine that lacks what the bars and the side bar read shows what it has', async () => {
  const full = engine();
  full.answer('get-folder-git-status', () => {
    throw new Error('not a folder');
  });
  const without = async (missing: readonly RemoteMethod[]) => open({ ...full, has: (method) => !missing.includes(method) });
  const accountless = await without(['get-claude-accounts', 'get-process-usage', 'get-codex-usage']);
  assertInOrder(await accountless.lineWith('Claude 5h'), '2/4 sessions', 'Claude 5h', '42%');
  assert.doesNotMatch(await accountless.frame(), /RAM|Codex 5h|⎇/);
  await accountless.destroy();
  const old = await without(['get-usage', 'get-folder-git-status', 'get-sessions-later', 'get-notifications', 'get-project-vcs']);
  assert.doesNotMatch(await old.frame(), /Claude 5h|Notifications|⎇/);
  // The side bar's row, not the one of the Projects list.
  await old.rightClick('▸ field-notes');
  assert.equal(old.hosts.dialogs.asked.get()[0]?.title, 'field-notes');
  await old.destroy();
});

test("the header says the session's state, name, CLI, project, branch and context, and has its menu", async () => {
  const link = engine();
  const shell = await open(link);
  await shell.click('Add the tide table');
  assertInOrder(await shell.header(), 'Add the tide table', 'Claude', '142k 55%', 'harbor-app', '⎇ main', '● working', '⋯');
  await shell.run(() => link.emit('session-context', 's1', { tokens: 95, window: 100 }));
  assert.match(await shell.header(), /95 95%/);
  await shell.click('⋯');
  assert.equal(shell.hosts.dialogs.asked.get()[0]?.title, 'Add the tide table');
  await shell.press('escape');
  // Only "⋯" and the right button open it.
  await shell.click('harbor-app · ⎇');
  assert.equal(shell.hosts.dialogs.asked.get().length, 0);
  await shell.rightClick('harbor-app · ⎇');
  assert.equal(shell.hosts.dialogs.asked.get()[0]?.title, 'Add the tide table');
  await shell.press('escape');
  // It ends while it is on the screen.
  await shell.run(() => link.emit('process-exited', 's1', 0));
  assertInOrder(await shell.header(), 'Add the tide table', '· stopped', '⋯');
  await shell.run(() => shell.hosts.navigation.navigation.open('sessions.chat', { sessionId: 't1' }));
  assert.doesNotMatch(await shell.header(), /Claude|Terminal/);
  await shell.run(() => shell.hosts.navigation.navigation.open('terminal.live', { sessionId: 'unknown' }));
  assert.match(await shell.header(), /New session/);
  await shell.destroy();
});

test('the next and the previous session are a key away, and one alone says so', async () => {
  const link = engine();
  const shell = await open(link);
  // From no session, the first one.
  await shell.press('ctrl+]', 'j');
  assert.equal(shell.front(), 's1');
  await shell.press('ctrl+]', 'j');
  assert.equal(shell.front(), 's2');
  await shell.press('ctrl+]', 'j');
  assert.equal(shell.front(), 's1');
  await shell.press('ctrl+]', 'k');
  assert.equal(shell.front(), 's2');
  // The Chat stays the Chat; a plain terminal is shown as one.
  await shell.run(() => shell.hosts.navigation.navigation.open('sessions.chat', { sessionId: 's2' }));
  await shell.press('ctrl+]', 'j');
  assert.deepEqual([shell.front(), shell.hosts.navigation.places.get().top.viewId], ['s1', 'sessions.chat']);
  await shell.run(() => link.emit('cli-busy-state', 't1', false));
  await shell.press('ctrl+]', 'k');
  assert.deepEqual([shell.front(), shell.hosts.navigation.places.get().top.viewId], ['t1', 'terminal.live']);
  await shell.run(() => link.emit('process-exited', 't1', 0));
  await shell.run(() => shell.hosts.navigation.navigation.open('terminal.live', { sessionId: 's2' }));
  await shell.run(() => link.emit('process-exited', 's1', 0));
  await shell.press('ctrl+]', 'k');
  assert.equal(shell.front(), 's2');
  assert.match(await shell.frame(), /No other open session/);
  await shell.destroy();
});

test('"new session like this one" starts one with what this one was started with', async () => {
  const link = engine();
  const shell = await open(link);
  await shell.click('Add the tide table');
  await shell.press('ctrl+]', 'd');
  assert.deepEqual(link.callsOf('launch-session'), [[{ mode: 'new', projectPath: ROOT, projectId: 'harbor', runtime: 'claude', options: { model: 'opus', runtime: 'claude' } }]]);
  assert.equal(shell.front(), 'n1');
  await shell.run(() => shell.hosts.navigation.navigation.open('terminal.live', { sessionId: 't1' }));
  await shell.press('ctrl+]', 'd');
  assert.deepEqual(link.callsOf('launch-session').at(-1), [{ mode: 'new', projectPath: ROOT, projectId: 'harbor', runtime: 'terminal' }]);
  await shell.destroy();
});

test('at 80 by 24 the prefix shows every key that can follow it, and the header is one line', async () => {
  const shell = await open(engine(), 80, 24);
  await shell.click('Add the tide table');
  assert.match(await shell.lineWith('⋯'), /55% ███.*● working ⋯/);
  await shell.press('ctrl+]');
  const frame = await shell.frame();
  for (const words of [/m session/, /k\/j other session/, /d new/, /t hide side bar/, /h keys/, /esc cancel/]) assert.match(frame, words);
  await shell.press('escape');
  assert.doesNotMatch(await shell.frame(), /esc cancel/);
  await shell.destroy();
});

test('the side bar is hidden, shown while it has the keyboard, made wider and narrower, by keys and by its line', async () => {
  const shell = await open(engine());
  await shell.press('ctrl+]', 't');
  assert.equal(shell.hosts.preferences.get(SIDEBAR_HIDDEN), true);
  assert.doesNotMatch(await shell.frame(), /≡ Axiboard/);
  await shell.press('ctrl+]', 'f');
  assert.match(await shell.frame(), /≡ Axiboard/);
  await shell.press('ctrl+]', 't');
  assert.equal(shell.hosts.preferences.get(SIDEBAR_HIDDEN), false);
  await shell.press('ctrl+]', '=');
  assert.equal(shell.hosts.preferences.get(SIDEBAR_WIDTH), 36);
  await shell.press('ctrl+]', '-');
  assert.equal(shell.hosts.preferences.get(SIDEBAR_WIDTH), 32);
  // A session in another folder than the root says its branch.
  assert.match(await shell.lineWith('Tide branch'), /⎇ main/);
  await shell.run(() => shell.setup.mockMouse.drag(31, 12, 47, 12));
  assert.equal(shell.hosts.preferences.get(SIDEBAR_WIDTH), 48);
  // Wide enough, a row says who runs it beside the branch.
  assert.match(await shell.lineWith('Tide branch'), /⎇ main Claude/);
  await shell.destroy();
});

test('on a narrow or zoomed screen "t" shows the side bar and takes it away', async () => {
  const narrow = await open(engine(), 80, 24);
  await narrow.click('Add the tide table');
  await narrow.press('ctrl+]', 't');
  assert.match(await narrow.frame(), /≡ Axiboard/);
  await narrow.press('ctrl+]', 't');
  assert.doesNotMatch(await narrow.frame(), /≡ Axiboard/);
  // Nothing is kept: a wider screen still has its side bar.
  assert.equal(narrow.hosts.preferences.get(SIDEBAR_HIDDEN), false);
  await narrow.destroy();
  const wide = await open(engine());
  await wide.press('ctrl+]', 'z');
  assert.doesNotMatch(await wide.frame(), /≡ Axiboard/);
  await wide.press('ctrl+]', 't');
  assert.match(await wide.frame(), /≡ Axiboard/);
  await wide.destroy();
});

test('a session that has just started is asked for its account again until it says one', async () => {
  const link = engine();
  const accounts = [ACCOUNT('a', 'Work'), ACCOUNT('b', 'Home')];
  let pending = true;
  link.answer('get-claude-accounts', () => ({ accounts, current: 'a', pending }));
  const shell = await open(link);
  assert.doesNotMatch(await shell.frame(), /Claude \(Work\)/);
  pending = false;
  await shell.run(() => new Promise((done) => setTimeout(done, 2100)));
  assert.match(await shell.frame(), /Claude \(Work\) 5h/);
  await shell.destroy();
});

test('the side bar counts no unread notification where the setting hides the number', async () => {
  const link = engine();
  link.answer('get-global-settings', { values: { notificationsNumber: false }, options: {} });
  const hidden = await open(link);
  assert.doesNotMatch(await hidden.frame(), /2 unread/);
  await hidden.destroy();
  // A computer that does not tell its settings shows the number.
  const old = await open({ ...link, has: (method) => method !== 'get-global-settings' });
  assert.match(await old.frame(), /Notifications.*2 unread/);
  await old.destroy();
});

test('a header with no room for the state says the name alone', async () => {
  const shell = await open(engine(), 24, 24);
  await shell.run(() => shell.hosts.navigation.navigation.open('terminal.live', { sessionId: 's1' }));
  const header = await shell.lineWith('⋯');
  assert.ok(header.includes('Add the tide') && !header.includes('●'), header);
  await shell.destroy();
});

test('left folds a project and right shows its sessions again; "." opens the menu of a row', async () => {
  const shell = await open(engine());
  assert.match(await shell.lineWith('Add the tide table'), /★ Add the tide table.*55%/);
  // Axiboard, the notifications, then the project.
  await shell.press('down', 'down', 'left');
  assert.deepEqual(shell.hosts.preferences.get(FOLDED), ['harbor']);
  assert.doesNotMatch(await shell.frame(), /Add the tide table/);
  await shell.press('right');
  assert.deepEqual(shell.hosts.preferences.get(FOLDED), []);
  await shell.press('.');
  assert.equal(shell.hosts.dialogs.asked.get()[0]?.title, 'harbor-app');
  await shell.press('escape', 'down', '.');
  assert.equal(shell.hosts.dialogs.asked.get()[0]?.title, 'Add the tide table');
  await shell.press('escape');
  await shell.click('Notifications');
  assert.match(await shell.frame(), /\[alerts\.notifications]/);
  await shell.destroy();
});

test('a prefix or a shortcut that a terminal sends as another key is refused', async () => {
  const shell = await open(engine());
  await shell.press('ctrl+]', 'space');
  await shell.type('prefix key');
  await shell.press('return', 'backspace', 'backspace', 'backspace', 'backspace', 'backspace', 'backspace');
  await shell.type('ctrl+m');
  await shell.press('return');
  assert.match(await shell.frame(), /cannot tell ctrl\+m from enter/);
  await shell.destroy();
  // A key recorded on the Shortcuts page likewise.
  const page = await open(engine(), 140, 30, [...VIEWS, ...SHORTCUTS]);
  await page.press('ctrl+]', 'h');
  await page.press('j', 'c', 'ctrl+h');
  assert.match(await page.frame(), /cannot tell ctrl\+h from backspace/);
  await page.destroy();
});

test('the limits are read again every five minutes', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const link = engine();
  const shell = await open(link);
  const reads = (): number[] => [link.callsOf('get-claude-accounts').length, link.callsOf('get-usage').length, link.callsOf('get-codex-usage').length];
  const before = reads();
  await shell.run(() => t.mock.timers.tick(5 * 60_000));
  assert.ok(
    reads().every((count, at) => count > (before[at] ?? 0)),
    `${before.join()} then ${reads().join()}`,
  );
  await shell.destroy();
});

test('a CLI that gives no limits is said so only once it had some, and says when the ones shown were read', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const link = engine();
  link.answer('get-claude-accounts', { accounts: [ACCOUNT('a', 'Work')], current: 'a', pending: false });
  link.answer('get-codex-usage', { _error: true, message: 'Codex did not answer in time.' });
  link.answer('get-usage', { limits: [{ kind: 'session', percent: 42 }], readAt: new Date(2026, 0, 1, 14, 5).getTime() });
  const shell = await open(link, 220);
  assert.match(await shell.frame(), /Claude 5h[^\n]*read at 14:05/);
  assert.doesNotMatch(await shell.frame(), /n\/a/);
  link.answer('get-usage', { _error: true, message: 'Claude Code did not answer in time.' });
  await shell.run(() => t.mock.timers.tick(5 * 60_000));
  assert.match(await shell.frame(), /Claude n\/a/);
  assert.doesNotMatch(await shell.frame(), /Codex n\/a|Claude 5h/);
  await shell.destroy();
});

test('Claude Code that gave no limits is asked once more a minute later, and no more until the next round', async (t) => {
  const link = engine();
  const accounts = [ACCOUNT('a', 'Work'), ACCOUNT('b', 'Home')];
  link.answer('get-claude-accounts', (id: unknown) => ({ accounts, current: id === 's2' ? 'b' : 'a', pending: false }));
  link.answer('get-usage', (account: unknown) => (account === 'b' ? { _error: true } : { limits: [{ kind: 'session', percent: 42 }] }));
  const shell = await open(link);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  await shell.run(() => shell.hosts.navigation.navigation.open('terminal.live', { sessionId: 's2' }));
  assert.match(await shell.frame(), /Claude \(Home\) n\/a/);
  const asked = link.callsOf('get-usage').length;
  await shell.run(() => t.mock.timers.tick(60_000));
  assert.equal(link.callsOf('get-usage').length, asked + 1);
  await shell.run(() => t.mock.timers.tick(60_000));
  assert.equal(link.callsOf('get-usage').length, asked + 1);
  // Another account that gives none in the same round has its own one more.
  link.answer('get-usage', { _error: true });
  await shell.run(() => shell.hosts.navigation.navigation.open('terminal.live', { sessionId: 's1' }));
  assert.match(await shell.frame(), /Claude \(Work\) n\/a/);
  const again = link.callsOf('get-usage').length;
  await shell.run(() => t.mock.timers.tick(60_000));
  assert.equal(link.callsOf('get-usage').length, again + 1);
  await shell.destroy();
});

test('a session of no project is listed apart, and no branch is asked for its folder', async () => {
  const link = engine();
  const loose = { sessionId: 's9', name: 'Loose end', projectPath: '/work/loose', runtime: 'claude' };
  link.answer('get-projects', [...FOLDERS, { folder: '-work-loose', projectPath: '/work/loose', sessions: [loose] }]);
  const shell = await open(link);
  assert.match(await shell.frame(), /Other sessions[\s\S]*Loose end/);
  assert.deepEqual([...new Set(link.callsOf('get-folder-git-status').map(([folder]) => folder))], [TREE]);
  await shell.destroy();
});

test('on the Session Overview the next and previous keys are its own: the shell steps through nothing', async () => {
  const shell = await open(engine(), 140, 30, [...VIEWS, stub('session-overview.all')]);
  await shell.run(() => shell.hosts.navigation.navigation.open('session-overview.all', {}));
  await shell.press('ctrl+]');
  const frame = await shell.frame();
  assert.match(frame, /esc cancel/);
  assert.doesNotMatch(frame, /other session/);
  await shell.press('j');
  assert.deepEqual([shell.front(), shell.hosts.navigation.places.get().top.viewId], [undefined, 'session-overview.all']);
  await shell.destroy();
});
