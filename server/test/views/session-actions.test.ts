// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the menu of a session offers and does, with dialogs answered from a script.
import { fieldsOf, isList } from '../../../src/common/unknown-values';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Project, Session } from '@axiboard/shared/remote/dto';
import { defaults } from '@axiboard/shared/session-view-model';
import { newLikeThis } from '../../src/views/sessions/like-this';
import { archive, change, fork, linkPull, move, openSession, rename, resume, stop } from '../../src/views/sessions/session-actions';
import { menuOf, openMenu, type MenuFacts } from '../../src/views/sessions/session-menu';
import { setAside, timeOf } from '../../src/views/sessions/set-aside';
import { settingsOf } from '../../src/views/sessions/view-choices';
import { fakeDeps } from './support/fakes';

const session: Session = { sessionId: 's1', projectPath: '/code/app', name: 'Fix', aiTitle: 'AI title', projectId: 'p1' };
const project = (id: string, extra: Partial<Project> = {}): Project => ({ id, name: id, root: `/r/${id}`, status: 'active', snoozedUntil: null, defaultCwd: null, folders: [], tracks: [], schedules: [], sessions: [], ...extra });
const projects = [project('p1', { tracks: [{ id: 't1', name: 'API', status: 'active', cwd: null, cli: null, sessions: [] }] }), project('p2', { status: 'done' })];

test('a change that the computer refuses is said, and the lists are read either way', async () => {
  const deps = fakeDeps({ 'toggle-star': { error: 'Gone' } });
  assert.equal(await change(deps, 'toggle-star', 's1'), false);
  assert.deepEqual(deps.dialogs.notices, ['Gone']);
  assert.equal(deps.reloads(), 1);
});

test('resume and fork open the terminal of the session started', async () => {
  const deps = fakeDeps({ 'launch-session': { sessionId: 'n1' } });
  await resume(deps, session);
  await fork(deps, session);
  assert.deepEqual(deps.link.callsOf('launch-session'), [[{ mode: 'resume', sessionId: 's1' }], [{ mode: 'fork', sessionId: 's1' }]]);
  assert.deepEqual(
    deps.navigation.opened.map((one) => one.viewId),
    ['terminal.live', 'terminal.live'],
  );
  const refused = fakeDeps({ 'launch-session': { error: 'No CLI' } });
  await resume(refused, session);
  await fork(fakeDeps({ 'launch-session': null }), session);
  assert.deepEqual(refused.dialogs.notices, ['No CLI']);
  assert.equal(refused.navigation.opened.length, 0);
});

test('a plain terminal that ended is started by opening it, as it has no chat to show', async () => {
  const deps = fakeDeps({ 'launch-session': { sessionId: 's1' } });
  openSession(deps, { ...session, type: 'terminal' }, () => false);
  await new Promise((done) => setImmediate(done));
  assert.deepEqual(deps.link.callsOf('launch-session'), [[{ mode: 'resume', sessionId: 's1' }]]);
  assert.deepEqual(deps.navigation.opened, [{ viewId: 'terminal.live', target: { sessionId: 's1' } }]);
});

test('a rename to the CLI title clears the custom name; no new name changes nothing', async () => {
  const deps = fakeDeps({ 'rename-session': null }, ['AI title']);
  await rename(deps, session);
  assert.deepEqual(deps.link.callsOf('rename-session'), [['s1', null]]);
  const other = fakeDeps({ 'rename-session': null }, [' New ']);
  await rename(other, session);
  assert.deepEqual(other.link.callsOf('rename-session'), [['s1', 'New']]);
  for (const answer of [null, '', 'Fix']) {
    const same = fakeDeps({}, [answer]);
    await rename(same, session);
    assert.equal(same.link.calls.length, 0);
  }
});

test('stop asks first; archive stops a running one first', async () => {
  const deps = fakeDeps({ 'stop-session': null }, [false, true]);
  await stop(deps, session);
  await stop(deps, session);
  assert.equal(deps.link.callsOf('stop-session').length, 1);
  const running = fakeDeps({ 'stop-session': null, 'archive-session': null });
  await archive(running, session, true);
  assert.deepEqual(
    running.link.calls.map((call) => call.method),
    ['stop-session', 'archive-session'],
  );
  // It says that it stopped it: a key alone may have archived it.
  assert.deepEqual(running.dialogs.notices, ['Stopped and archived: Fix']);
  const failed = fakeDeps({ 'stop-session': { error: 'no' }, 'archive-session': null });
  await archive(failed, session, true);
  assert.equal(failed.link.callsOf('archive-session').length, 0);
  const back = fakeDeps({ 'archive-session': null });
  await archive(back, { ...session, archived: 1 }, false);
  assert.deepEqual(back.link.callsOf('archive-session'), [['s1', 0]]);
});

test('moving files a session in a project or a track, or takes it out', async () => {
  const deps = fakeDeps({ 'set-session-assignment': null }, ['p1|t1', '|', null]);
  await move(deps, session, projects);
  await move(deps, session, projects);
  await move(deps, session, projects);
  assert.deepEqual(deps.link.callsOf('set-session-assignment'), [
    ['s1', 'p1', 't1'],
    ['s1', null, null],
  ]);
  const choices = deps.dialogs.asked[0]?.asked['choices'];
  const titles = (isList(choices) ? choices : []).map((choice) => [fieldsOf(choice)['title'], fieldsOf(choice)['detail']].filter(Boolean).join(' · '));
  assert.deepEqual(titles, ['p1 · current', 'p1 › API', 'Remove from its project · stays in the Sessions list']);
  const none = fakeDeps();
  await move(none, { ...session, projectId: null }, []);
  assert.deepEqual(none.dialogs.notices, ['No projects on this computer yet']);
  const filed = fakeDeps();
  await move(filed, { ...session, trackId: 't1', projectId: 'p1' }, projects);
});

test('a session that only its folder puts in a project is marked as in it', async () => {
  const deps = fakeDeps({}, [null]);
  await move(deps, { ...session, projectId: null, projectPath: '/r/p1/sub' }, projects);
  const choices = deps.dialogs.asked[0]?.asked['choices'];
  assert.deepEqual(
    (isList(choices) ? choices : []).map((choice) => fieldsOf(choice)['detail'] ?? ''),
    ['current', ''],
  );
});

test('linking a pull request sends its address', async () => {
  const deps = fakeDeps({ 'link-pull-request': { ok: true } }, [' https://github.com/o/r/pull/1 ', '']);
  await linkPull(deps, session);
  await linkPull(deps, session);
  assert.deepEqual(deps.link.callsOf('link-pull-request'), [['s1', 'https://github.com/o/r/pull/1']]);
});

test('later: a preset, a typed time, bringing it back, and leaving', async () => {
  const now = new Date('2026-12-20T10:00:00');
  assert.equal(timeOf('2026-12-24 9:30')?.getHours(), 9);
  assert.equal(timeOf('tomorrow'), null);
  assert.equal(timeOf('2026-03-01T07:05')?.getMinutes(), 5);
  for (const none of ['2026-02-30 10:00', '2026-13-01 10:00', '2026-03-01 24:00', '2026-03-01 10:60']) assert.equal(timeOf(none), null, none);
  const preset = fakeDeps({ 'set-session-later': { ok: true }, 'stop-session': null }, ['2026-12-21T09:00:00.000Z', 'why', true]);
  await setAside(preset, session, { running: true, now });
  assert.deepEqual(preset.link.callsOf('set-session-later'), [['s1', { until: '2026-12-21T09:00:00.000Z', note: 'why' }]]);
  assert.equal(preset.link.callsOf('stop-session').length, 1);
  const typed = fakeDeps({ 'set-session-later': { ok: true } }, ['other', '2026-12-24 09:30', '']);
  await setAside(typed, session, { running: false, before: { until: '2026-12-22T10:00:00.000Z', note: 'n' }, now });
  assert.equal(typed.link.callsOf('set-session-later').length, 1);
  // It opens on tomorrow morning, as the desktop's window does.
  const first = fakeDeps({}, ['other', null]);
  await setAside(first, session, { running: false, now });
  assert.equal(first.dialogs.asked[0]?.asked['initial'], new Date('2026-12-21T09:00:00').toISOString());
  assert.equal(first.dialogs.asked[1]?.asked['initial'], '2026-12-21 09:00');
  const back = fakeDeps({ 'set-session-later': { ok: true } });
  await menuOf(back, session, { ...facts, later: { until: '2026-12-22T10:00:00.000Z', note: '' } })
    .find((item) => item.id === 'bring-back')
    ?.run();
  assert.deepEqual(back.link.callsOf('set-session-later'), [['s1', null]]);
  for (const script of [[null], ['other', null], ['other', '2020-01-01 10:00'], ['other', 'soon'], ['2026-12-21T09:00:00.000Z', null]]) {
    const left = fakeDeps({}, script);
    await setAside(left, session, { running: false, now });
    assert.equal(left.link.calls.length, 0);
  }
  const refused = fakeDeps({ 'set-session-later': { error: 'off' }, 'stop-session': null }, ['2026-12-21T09:00:00.000Z', '', true]);
  await setAside(refused, session, { running: true, now });
  assert.equal(refused.link.callsOf('stop-session').length, 0);
});

const pull = { url: 'https://github.com/o/shop/pull/4', repo: 'o/shop', number: 4, title: 't', isDraft: false, review: null, checks: null, state: 'OPEN' as const };
const facts: MenuFacts = { running: false, unread: false, projects, later: undefined, pulls: [pull], changed: true };

test('the menu offers what the session can do, running or not', () => {
  const ids = (extra: Partial<MenuFacts>, one: Session = session, missing: never[] = []) => menuOf(fakeDeps({}, [], { missing }), one, { ...facts, ...extra }).map((item) => item.id);
  assert.deepEqual(ids({}), ['chat', 'resume', 'resume-options', 'fork', 'split', 'rename', 'star', 'move', 'unread', 'later', 'continue', 'learn', 'ask-agent', 'changes', `open:${pull.url}`, 'link-pull-request', `unlink:${pull.url}`, 'review-work', 'branch-checks', 'commands', 'new', 'new-here', 'archive']);
  assert.deepEqual(ids({ running: true, changed: false, pulls: [] }), ['terminal', 'chat', 'fork', 'split', 'rename', 'star', 'move', 'unread', 'later', 'continue', 'learn', 'ask-agent', 'link-pull-request', 'review-work', 'branch-checks', 'commands', 'attach', 'restart', 'stop', 'new', 'new-here', 'archive']);
  assert.deepEqual(ids({}, { ...session, type: 'terminal', projectId: null }), ['resume', 'split', 'rename', 'star', 'commands', 'new', 'new-here']);
  // Set aside, it is brought back or its time changed; with Later turned off, or archived, neither.
  const aside = { later: { until: '2099-01-01T09:00:00.000Z', note: '' } };
  assert.deepEqual(
    ids(aside).filter((id) => id === 'bring-back' || id === 'later'),
    ['bring-back', 'later'],
  );
  assert.ok(!ids({ ...aside, laterOff: true }).includes('later'));
  assert.ok(!ids(aside, { ...session, archived: 1 }).includes('bring-back'));
  // An archived session has no new split, and keeps the one it is in to leave.
  assert.ok(!ids({}, { ...session, type: 'terminal', archived: 1 }).includes('split'));
  assert.ok(ids({ inSplit: true }, { ...session, type: 'terminal', archived: 1 }).includes('split'));
  assert.ok(!ids({}, { ...session, runtime: 'opencode' }).includes('fork'));
});

test('each item of the menu does its thing', async () => {
  const answers = { 'toggle-star': null, 'mark-read': null, 'mark-unread': null, 'unlink-pull-request': null, 'launch-session': { sessionId: 'n' }, 'archive-session': null, 'stop-session': null, 'rename-session': null, 'set-session-later': { ok: true }, 'link-pull-request': null, 'set-session-assignment': null };
  const run = async (id: string, extra: Partial<MenuFacts> = {}, one: Session = session, script: unknown[] = []) => {
    const deps = fakeDeps(answers, script);
    await menuOf(deps, one, { ...facts, ...extra })
      .find((item) => item.id === id)
      ?.run();
    return deps;
  };
  assert.equal((await run('chat')).navigation.opened[0]?.viewId, 'sessions.chat');
  assert.equal((await run('terminal', { running: true })).navigation.opened[0]?.viewId, 'terminal.live');
  assert.equal((await run('resume')).link.callsOf('launch-session').length, 1);
  assert.equal((await run('resume-options')).navigation.opened[0]?.target.focusOn?.['resume'], 's1');
  for (const split of ['right', 'down', 'add', 'remove']) {
    assert.deepEqual((await run('split', { inSplit: true }, session, [split])).navigation.opened[0], { viewId: 'terminal.live', target: { sessionId: 's1', focusOn: { split } } });
  }
  assert.equal((await run('split', {}, session, [null])).navigation.opened.length, 0);
  assert.equal((await run('fork')).link.callsOf('launch-session').length, 1);
  await run('rename', {}, session, ['x']);
  assert.equal((await run('star', {}, { ...session, starred: 1 })).link.callsOf('toggle-star').length, 1);
  assert.equal((await run('unread', { unread: true })).link.callsOf('mark-read').length, 1);
  assert.equal((await run('unread')).link.callsOf('mark-unread').length, 1);
  await run('move');
  await run('later');
  assert.equal((await run('continue')).navigation.opened[0]?.viewId, 'sessions.handoff');
  assert.deepEqual((await run('commands')).navigation.opened[0], { viewId: 'agent-setup.catalog', target: { sessionId: 's1', projectId: 'p1' } });
  assert.deepEqual((await run('commands', {}, { ...session, projectId: null })).navigation.opened[0], { viewId: 'sessions.commands', target: { sessionId: 's1' } });
  assert.deepEqual((await run('ask-agent')).navigation.opened[0], { viewId: 'agents.ask', target: { focusOn: { from: 's1' } } });
  assert.deepEqual((await run('learn')).navigation.opened[0], { viewId: 'agents.learn', target: { focusOn: { mode: 'session', sessionId: 's1' } } });
  assert.deepEqual((await run('learn', {}, { ...session, agentId: 'a1' })).navigation.opened[0]?.target, { focusOn: { mode: 'session', sessionId: 's1', profileId: 'a1' } });
  assert.equal((await run('changes')).navigation.opened[0]?.viewId, 'sessions.changes');
  assert.deepEqual((await run(`open:${pull.url}`)).dialogs.notices, [pull.url]);
  await run('link-pull-request', {}, session, ['u']);
  assert.equal((await run(`unlink:${pull.url}`)).link.callsOf('unlink-pull-request').length, 1);
  assert.deepEqual((await run('new-here')).navigation.opened[0]?.target, { projectId: 'p1', folder: '/code/app' });
  assert.deepEqual((await run('new-here', {}, { ...session, projectId: null })).navigation.opened[0]?.target, { folder: '/code/app' });
  // Like this one: in its folder, project and track.
  assert.deepEqual((await run('new', {}, { ...session, trackId: 't1' })).link.callsOf('launch-session'), [[{ mode: 'new', projectPath: '/code/app', projectId: 'p1', trackId: 't1', runtime: 'claude' }]]);
  assert.equal((await run('restart', { running: true }, session, [false])).link.callsOf('stop-session').length, 0);
  await run('stop', { running: true }, session, [true]);
  assert.equal((await run('archive')).link.callsOf('archive-session').length, 1);
});

test('the menu is asked, and the chosen item runs', async () => {
  const deps = fakeDeps({ 'toggle-star': null }, ['star', null]);
  await openMenu(deps, session, facts);
  await openMenu(deps, session, facts);
  assert.equal(deps.link.callsOf('toggle-star').length, 1);
  assert.equal(deps.dialogs.asked[0]?.title, 'Fix');
});

test('the settings of "Filter & view" that the cards and the list share', () => {
  const view = { ...defaults(), includeClosed: true };
  const all = settingsOf(view, false);
  assert.deepEqual(
    all.map((setting) => setting.title),
    ['Group by', 'Sort by', 'Order', 'Status', 'Pinned', 'Period', 'CLI', 'Closed sessions', 'Archived sessions'],
  );
  let next = view;
  const set = (title: string, value: string) => {
    next =
      settingsOf(next, false)
        .find((setting) => setting.title === title)
        ?.set(next, value) ?? next;
  };
  set('Group by', 'project');
  set('Sort by', 'name');
  set('Order', 'asc');
  set('Status', 'running');
  set('Pinned', 'pinned');
  set('Period', 'today');
  set('CLI', 'codex');
  set('Closed sessions', 'hide');
  set('Archived sessions', 'show');
  assert.deepEqual(next, { includeClosed: false, showArchived: true, filters: { status: 'running', pinned: 'pinned', clis: ['codex'], period: 'today', place: null }, sort: { by: 'name', dir: 'asc' }, group: { by: 'project' } });
  for (const title of ['Group by', 'Sort by', 'Order', 'Status', 'Pinned', 'Period', 'CLI']) set(title, 'nonsense');
  assert.equal(next.group.by, 'none');
  assert.deepEqual(next.filters.clis, []);
});

test('"new session like this one" is filed where its session is now: a project and a track, or neither', async () => {
  const deps = fakeDeps({ 'launch-session': { sessionId: 'n1' } });
  const plain = { projectPath: '/code/app', type: 'terminal' };
  await newLikeThis(deps, { ...plain, sessionId: 't1', name: 'Filed', projectId: 'p1', trackId: 'k1' });
  await newLikeThis(deps, { ...plain, sessionId: 't2', name: 'Loose' });
  assert.deepEqual(deps.link.callsOf('launch-session'), [[{ mode: 'new', projectPath: '/code/app', projectId: 'p1', trackId: 'k1', runtime: 'terminal' }], [{ mode: 'new', projectPath: '/code/app', runtime: 'terminal' }]]);
  assert.deepEqual(deps.dialogs.notices, []);
  // A CLI the user added is not started here yet: it is said, and a plain terminal does not pass for it.
  await newLikeThis(deps, { ...plain, sessionId: 't3', name: 'Mine', otherCli: { id: 'mine', name: 'Mine' } });
  assert.deepEqual(deps.dialogs.notices, ['This is a plain terminal: only the desktop app starts Mine for now.']);
});
