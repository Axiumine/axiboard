// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The other side of each choice the views make: what is missing, empty, unknown or older.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Phase, Project, ProjectPlan, Session } from '@axiboard/shared/remote/dto';
import { VIEWS as ACCESS } from '../../src/views/access/index';
import { appsOf } from '../../src/views/access/apps-model';
import { pairingOf } from '../../src/views/access/remote-model';
import { VIEWS as ALERTS } from '../../src/views/alerts/index';
import { downloadFile } from '../../src/views/alerts/sent-files';
import { VIEWS as PLAN } from '../../src/views/plan/index';
import { moveChange, phaseKey } from '../../src/views/plan/model';
import { VIEWS as SESSIONS } from '../../src/views/sessions/index';
import { pickFolder } from '../../src/views/sessions/folder-picker';
import { askFolders } from '../../src/views/sessions/new-folders';
import { optionFields } from '../../src/views/sessions/options-form';
import { chooseBranch } from '../../src/views/sessions/project-actions';
import { toggleDone } from '../../src/views/sessions/project-flows';
import { projectMenuOf } from '../../src/views/sessions/project-menu';
import { tracksMenu } from '../../src/views/sessions/project-parts';
import { rename } from '../../src/views/sessions/session-actions';
import { menuOf, type MenuFacts } from '../../src/views/sessions/session-menu';
import { DEFAULT_CHOICES, listPreference } from '../../src/views/sessions/list-choices';
import { createFakeLink } from '../support/fake-link';
import { fakeDeps, fakeDialogs } from './support/fakes';
import { at, viewIn, wait } from './support/pick';
import { renderView } from './support/screens';

const view = (id: string) => viewIn([...ACCESS, ...ALERTS, ...PLAN, ...SESSIONS], id);

const project = (extra: Partial<Project> = {}): Project => ({ id: 'p1', name: 'Web', root: '/r/web', status: 'active', snoozedUntil: null, defaultCwd: null, folders: [], tracks: [], schedules: [], sessions: [], ...extra });
const store = { 'get-session-states': [], 'get-session-notices': {}, 'get-confirmations': [], 'get-project-tree': { projects: [] }, 'get-projects': [] };

test('answers with fields that are missing or of another kind', () => {
  assert.equal(at(appsOf({ projects: [{}] }).projects, 0).name, '');
  assert.deepEqual(pairingOf({ link: 'x' }, new Set())?.addresses, []);
});

test('phone access with no devices read, no port, a silent refusal and no routes', async () => {
  const status = { enabled: true, running: true, clients: [] };
  const link = createFakeLink({}, { computer: { 'remote-access-status': status, 'remote-access-start-pairing': {}, 'remote-access-cancel-pairing': true } });
  const screen = await renderView(view('access.phone'), {}, link, { width: 120, height: 50 });
  await screen.press('a');
  assert.match(await screen.frame(), /gave no pairing link/);
  await screen.press('p', 'escape');
  link.answer('remote-access-start-pairing', { link: 'axiboard://x', expiresAt: Date.now() + 60_000 });
  await screen.press('a');
  assert.ok(!(await screen.frame()).includes('From the Internet:'));
  await screen.destroy();
  const apps = createFakeLink({}, { computer: { 'external-apps-state': { isOn: true, hasRemoteAccess: true, addresses: [{ tunnel: 'cloudflare', url: 'https://down', isUp: false }] } } });
  const shown = await renderView(view('access.apps'), {}, apps, { width: 120 });
  assert.match(await shown.frame(), /does not answer now/);
  await shown.destroy();
  const tunnels = createFakeLink({}, { computer: { 'remote-access-status': status, 'remote-access-list-devices': [] } });
  const open = await renderView(view('access.tunnels'), {}, tunnels);
  await open.press('return', 'escape');
  assert.equal(tunnels.callsOf('remote-tunnel-setup').length, 0);
  await open.destroy();
});

test('versions of a file too far apart are not drawn', async () => {
  const lines = (word: string) => Array.from({ length: 2000 }, (_, index) => `${word}${index}`).join('\n');
  const diff = { sessionId: 's', diffId: 'd', oldFilePath: 'f', oldContent: lines('a'), newContent: lines('b'), tabName: 'f' };
  const screen = await renderView(view('alerts.changes'), {}, createFakeLink({ 'list-pending-diffs': [diff] }));
  assert.match(await screen.frame(), /Too many changes/);
  await screen.destroy();
});

test('a piece without a size ends the file it brought', async () => {
  const link = createFakeLink({ 'read-sent-file-chunk': { ok: true, base64: 'eA==' } });
  const { mkdtemp, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const folder = await mkdtemp(`${tmpdir()}/axiboard-edges-`);
  await downloadFile(link, { id: 'f', name: 'x', size: 1 }, folder);
  assert.equal(link.callsOf('read-sent-file-chunk').length, 1);
  const two = [
    { id: 'a', name: 'one', size: 1 },
    { id: 'b', name: 'two', size: 1 },
  ];
  const note = { id: 1, sessionId: '', kind: 'sent', title: 'T', body: '', session: '', project: null, count: 1, box: 'unread', createdAt: 0, lastAt: 1, files: two };
  const engine = createFakeLink({ 'get-notifications': { items: [note], counts: { unread: 1, read: 0, archived: 0 }, more: false }, 'list-folders': { path: folder, parent: null, folders: [] }, 'read-sent-file-chunk': { ok: true, size: 1, base64: 'eA==' } });
  const screen = await renderView(view('alerts.notifications'), {}, engine, { width: 120 });
  await screen.press('d', 'return');
  await screen.run(() => wait(100));
  assert.match(await screen.frame(), /Saved 2 files/);
  await screen.destroy();
  await rm(folder, { recursive: true, force: true });
});

const phase = (extra: Partial<Phase>): Phase => ({ title: 'P', line: 4, headingDone: null, ticked: 0, done: false, items: [], ...extra });
const plan = (phases: Phase[]): ProjectPlan => ({ plan: { phases, done: 0, total: phases.length, next: null }, todos: [], planPath: '', trackerPath: '', todosPath: '', hasPlan: true, hasTracker: true, hasTodos: false, store: 'db' });

test('a plan in files keeps no id: a line number names a phase, and nothing moves', () => {
  const old = phase({});
  assert.equal(phaseKey(old), '4');
  assert.equal(moveChange(plan([old, phase({ line: 8 })]), { kind: 'phase', phase: old, open: false }, 1), null);
});

test('an archived phase is brought back', async () => {
  const link = createFakeLink({ 'get-project-plan': plan([phase({ id: 'p9', archivedAt: '2026-12-01' })]), 'apply-plan-ops': { ok: true } });
  const screen = await renderView(view('plan.plan'), { projectId: 'w' }, link);
  await screen.press('v', 'r');
  assert.deepEqual(link.callsOf('apply-plan-ops'), [['w', [{ op: 'unarchive', id: 'p9' }]]]);
  await screen.destroy();
});

test('plan files without text, of another account, on an engine that cannot adopt', async () => {
  const plans = [{ filename: 'b.md', title: 'B', modified: new Date().toISOString(), dir: '/o' }];
  const answers = { 'get-plans': plans, 'locate-file': { root: '/o', relativePath: 'b.md', type: 'file' }, 'read-project-file': { ok: true }, 'get-project-tree': { projects: [project()] }, 'adopt-plan': { ok: true, phases: 2 } };
  const link = createFakeLink(answers);
  const screen = await renderView(view('plan.plans'), {}, link);
  await screen.press('down', 'a', 'return');
  assert.deepEqual(link.callsOf('adopt-plan'), [['p1', 'b.md', { dir: '/o' }]]);
  await screen.press('return', 'escape');
  await screen.destroy();
  const old = createFakeLink(answers, { missing: ['adopt-plan'] });
  const plain = await renderView(view('plan.plans'), {}, old);
  await plain.press('down', 'a', 'return');
  assert.equal(old.callsOf('adopt-plan').length, 0);
  await plain.destroy();
});

test('a chat with no session named, and a transcript that says little', async () => {
  const none = await renderView(view('sessions.chat'), {}, createFakeLink({ ...store, 'read-session-tail': {} }));
  assert.match(await none.frame(), /Nothing was said yet/);
  await none.destroy();
  const slow = Promise.withResolvers<unknown>();
  const link = createFakeLink({ ...store, 'read-session-tail': { entries: [], cursor: 1, earlier: 3, before: 7 }, 'read-session-entries': () => wait(20).then(() => ({})), 'read-session-before': () => slow.promise });
  const screen = await renderView(view('sessions.chat'), { sessionId: 's1' }, link);
  await screen.run(() => {
    link.emit('projects-changed');
    link.emit('projects-changed');
  });
  await screen.run(() => wait(100));
  assert.ok(link.callsOf('read-session-entries').length >= 2);
  await screen.press('p', 'return');
  await screen.destroy();
  slow.resolve({ entries: [] });
  await wait(10);
  const answered = createFakeLink({ ...store, 'read-session-tail': { entries: [], cursor: 1, earlier: 3, before: 7 }, 'read-session-before': {} });
  const second = await renderView(view('sessions.chat'), { sessionId: 's1' }, answered);
  await second.press('p', 'return');
  assert.ok(!(await second.frame()).includes('3 earlier messages'));
  await second.destroy();
});

test('a folder that cannot be read says why', async () => {
  const dialogs = fakeDialogs();
  const link = createFakeLink({ 'list-folders': () => Promise.reject(new Error('denied')) });
  assert.equal(await pickFolder(link, dialogs), null);
  assert.deepEqual(dialogs.notices, ['denied']);
});

test('a session continued in a CLI that is not the old one', async () => {
  const continuation = { title: 'T', cli: 'claude', projectPath: '/w', running: false, head: 'h', instructions: 'i' };
  const link = createFakeLink({ 'plan-continuation': continuation, 'get-harnesses': [{ id: 'gemini', label: 'Gemini', enabled: true }], 'get-effective-settings': {} });
  const screen = await renderView(view('sessions.handoff'), { sessionId: 's' }, link, { width: 120, height: 50 });
  assert.match(await screen.frame(), /sent to gemini/);
  await screen.destroy();
});

test('new session on an engine without accounts, for a plan line with no text, and while the lists load', async () => {
  const answers = { ...store, 'get-harnesses': [{ id: 'claude', label: 'Claude', enabled: true }], 'get-effective-settings': {}, 'launch-session': { sessionId: 'n' } };
  const link = createFakeLink({ ...answers, 'get-project-tree': { projects: [project()] } }, { missing: ['get-claude-accounts'] });
  const screen = await renderView(view('sessions.new'), { projectId: 'p1', focusOn: { planFile: 'todos' } }, link, { width: 100, height: 60 });
  await screen.press('ctrl+s');
  assert.equal(link.callsOf('launch-session').length, 1);
  await screen.destroy();
  const loading = createFakeLink({ ...answers, 'get-projects': () => new Promise(() => undefined) }, { missing: ['get-claude-accounts'] });
  const waiting = await renderView(view('sessions.new'), {}, loading);
  assert.match(await waiting.frame(), /Loading/);
  await waiting.destroy();
  const bare = createFakeLink({ ...answers, 'get-projects': [{ folder: 'f', projectPath: '/w', sessions: [{ sessionId: 'old', projectPath: '/w' }] }] }, { missing: ['get-claude-accounts'] });
  const resumed = await renderView(view('sessions.new'), { focusOn: { resume: 'old' } }, bare, { width: 100, height: 60 });
  assert.match(await resumed.frame(), /Resume with options/);
  await resumed.destroy();
});

test('a pull request is no list a launch may name: the session starts with no plan item', async () => {
  const answers = { ...store, 'get-harnesses': [{ id: 'claude', label: 'Claude', enabled: true }], 'get-effective-settings': {}, 'launch-session': { sessionId: 'n' } };
  const link = createFakeLink({ ...answers, 'get-project-tree': { projects: [project()] } }, { missing: ['get-claude-accounts'] });
  const screen = await renderView(view('sessions.new'), { projectId: 'p1', focusOn: { planFile: 'github-pulls', planText: 'o/r#1' } }, link, { width: 100, height: 60 });
  await screen.press('ctrl+s');
  assert.doesNotMatch(JSON.stringify(link.callsOf('launch-session')), /planItem/);
  assert.equal(link.callsOf('launch-session').length, 1);
  await screen.destroy();
});

test('an option holding what is no text shows empty', () => {
  assert.equal(optionFields('claude', { model: 5 }).find((field) => field.id === 'model')?.value, '');
});

test('a squad with no preset offered starts with no members named', async () => {
  const link = createFakeLink({ ...store, 'get-squad-presets': { presets: {}, clis: [] }, 'get-harnesses': [], 'start-squad': { sessions: [{}] } });
  const screen = await renderView(view('sessions.squad'), { projectId: 'p1' }, link, { width: 100, height: 40 });
  await screen.press('tab');
  await screen.type('Goal');
  await screen.press('ctrl+s');
  assert.equal(link.callsOf('start-squad').length, 1);
  await screen.destroy();
});

const track = { id: 't1', name: 'API', status: 'active' as const, cwd: null, cli: null, sessions: [] };

test('projects: an empty branch name, a worktree without one, schedules alone, a star and a default folder', async () => {
  const branch = fakeDeps({ 'update-project': { ok: true } }, ['shared', '']);
  await chooseBranch(branch, project());
  assert.deepEqual(branch.link.callsOf('update-project'), [['p1', { sharedBranch: true, branchName: null }]]);
  const answers = { 'list-project-tasks': { tasks: [] }, 'update-project': { ok: true }, 'get-project-git-status': {} };
  const detached = fakeDeps(answers, [false]);
  await toggleDone(detached, project({ folders: [{ path: '/w', mode: 'worktree' }] }), {});
  assert.equal(detached.link.callsOf('update-project').length, 0);
  const scheduled = fakeDeps(answers, [true]);
  await toggleDone(scheduled, project({ schedules: [{ id: 's', name: 'N', prompt: '', projectId: 'p1', trackId: null, cwd: null, every: 'day', atHour: 9, atMinute: 0, weekday: null, cron: null, cli: null, enabled: true, lastRunAt: null }] }), {});
  assert.equal(scheduled.link.callsOf('update-project').length, 1);
  const starred = projectMenuOf(fakeDeps(), project({ starred: true }), { live: {}, git: true, now: 0 });
  assert.ok(starred.some((item) => item.title === 'Unstar'));
  const cwd = fakeDeps({ 'update-track': { ok: true } }, ['t1', 'cwd', '']);
  await tracksMenu(cwd, project({ tracks: [track] }));
  assert.deepEqual(cwd.link.callsOf('update-track'), [['t1', { cwd: null }]]);
});

const session: Session = { sessionId: 's1', projectPath: '/w', summary: 'From the summary' };
const facts: MenuFacts = { running: true, unread: false, projects: [], later: undefined, pulls: [{ url: 'u', repo: 'o/r', number: 1, title: '', isDraft: false, review: null, checks: null, state: 'OPEN', readAt: 0 }], changed: false };

test('sessions: a title from the summary, an older engine, an archived one', async () => {
  const deps = fakeDeps({ 'rename-session': null }, ['New name']);
  await rename(deps, session);
  assert.deepEqual(deps.link.callsOf('rename-session'), [['s1', 'New name']]);
  const old = fakeDeps({}, [], { missing: ['continue-session', 'link-pull-request', 'save-session-attachment', 'get-active-sessions', 'set-session-later'] });
  const ids = menuOf(old, session, facts).map((item) => item.id);
  assert.ok(!ids.some((id) => ['continue', 'link', 'unlink:u', 'attach', 'restart', 'later'].includes(id)));
  const archived = menuOf(fakeDeps(), { ...session, archived: 1 }, { ...facts, running: false });
  assert.ok(archived.some((item) => item.title === 'Unarchive'));
});

test('a list on an engine without previews or the choice of messages', async () => {
  const sessions = [{ sessionId: 'z', projectPath: '/w', name: 'Zed' }];
  const link = createFakeLink({ ...store, 'get-projects': [{ folder: 'f', projectPath: '/w', sessions }], 'search-session-ids': ['z'] }, { missing: ['get-session-previews', 'search-sessions', 'get-sessions-later', 'get-session-pull-requests', 'list-pending-diffs', 'get-changed-sessions'] });
  const screen = await renderView(view('sessions.list'), {}, link, { width: 120 });
  await screen.run(() => screen.hosts.stores.preferences.set(listPreference(false), { ...DEFAULT_CHOICES, where: 'first' }));
  await screen.press('down', 'f');
  await screen.type('qqq');
  await screen.run(() => new Promise((done) => setTimeout(done, 500)));
  await screen.press('return');
  assert.deepEqual(link.callsOf('search-session-ids'), [['qqq', ['z']]]);
  await screen.destroy();
});

test('repositories inside a folder, all of them found', async () => {
  const deps = fakeDeps({ 'list-folders': { path: '/c', parent: null, folders: [] }, 'get-folder-git-status': { git: false }, 'find-folder-repositories': { repos: [{ path: '/c/a', rel: 'a' }] } }, ['add', 'here', true, 'done']);
  assert.deepEqual(await askFolders(deps), [
    { path: '/c', mode: 'in-place' },
    { path: '/c/a', mode: 'in-place' },
  ]);
});
