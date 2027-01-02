// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The orders of pinned and starred, restart and the brief.
import { viewIn } from './support/pick';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Project, Session } from '@axiboard/shared/remote/dto';
import { defaults } from '@axiboard/shared/session-view-model';
import { VIEWS as SESSIONS } from '../../src/views/sessions/index';
import type { ViewDefinition } from '../../src/ui/contract';
import { movedPinned, sessionList, type ListFacts } from '../../src/views/sessions/list-model';
import { movedStarred, type ProjectRowItem } from '../../src/views/sessions/projects-model';
import { restart } from '../../src/views/sessions/restart';
import { createFakeLink } from '../support/fake-link';
import { renderView } from './support/screens';
import { fakeDeps } from './support/fakes';

const view = (id: string): ViewDefinition => viewIn(SESSIONS, id);
const session = (id: string, extra: Partial<Session> = {}): Session => ({ sessionId: id, projectPath: '/w', name: id, projectId: 'p1', modified: '2026-12-20T10:00:00Z', ...extra });
const pinned = [session('a', { starred: 1, pinRank: 1 }), session('b', { starred: 1, pinRank: 0 }), session('c')];
const facts: ListFacts = { projects: [], live: {}, notices: { ready: new Set(), attention: new Set() }, reviewing: new Set(), launches: new Map(), later: {}, pullRequests: {} };

test('in a project the pinned sessions come first, in their order, and move among themselves', () => {
  const all = { ...defaults(), includeClosed: true };
  const list = sessionList(pinned, all, facts, { inProject: true, searchIds: null, now: Date.now() });
  assert.deepEqual(
    list.rows.map((row) => row.key),
    ['g:pinned', 'b', 'a', 'g:__all__', 'c'],
  );
  assert.deepEqual(movedPinned(list.rows, 'b', 1), ['a', 'b']);
  assert.equal(movedPinned(list.rows, 'b', -1), null);
  assert.equal(movedPinned(list.rows, 'c', 1), null);
  const only = sessionList(pinned.slice(0, 2), all, facts, { inProject: true, searchIds: null, now: Date.now() });
  assert.deepEqual(
    only.rows.map((row) => row.key),
    ['g:pinned', 'b', 'a'],
  );
  assert.equal(sessionList([], all, facts, { inProject: true, searchIds: null, now: Date.now() }).rows.length, 0);
});

const project = (id: string, extra: Partial<Project> = {}): Project => ({ id, name: id, root: `/r/${id}`, status: 'active', snoozedUntil: null, defaultCwd: null, folders: [], tracks: [], schedules: [], sessions: [], ...extra });

test('a starred project moves among the starred ones only', () => {
  const row = (id: string): ProjectRowItem => ({ kind: 'project', key: id, project: project(id) });
  const rows: ProjectRowItem[] = [{ kind: 'group', key: 'g:starred', label: 'Starred (2)' }, row('x'), row('y'), { kind: 'group', key: 'g:active', label: 'Active (1)' }, row('z')];
  assert.deepEqual(movedStarred(rows, 'x', 1), ['y', 'x']);
  assert.equal(movedStarred(rows, 'y', 1), null);
  assert.equal(movedStarred(rows, 'z', -1), null);
  assert.equal(movedStarred(rows.slice(3), 'z', 1), null);
  assert.deepEqual(movedStarred(rows.slice(0, 3), 'y', -1), ['y', 'x']);
});

const store = { 'get-session-states': [], 'get-session-notices': {}, 'get-confirmations': [] };

test('shift and an arrow send the new order of pinned sessions and starred projects', async () => {
  const link = createFakeLink({
    ...store,
    'get-project-tree': { projects: [project('p1', { starred: true, starRank: 0 }), project('p2', { starred: true, starRank: 1 })] },
    'get-projects': [{ folder: 'f', projectPath: '/w', sessions: pinned }],
    'set-pinned-order': null,
    'set-starred-order': null,
    'get-session-previews': { b: 'Last words' },
  });
  const sessions = await renderView(view('sessions.project'), { projectId: 'p1' }, link, { width: 100, height: 30 });
  await sessions.press('down', 'shift+down');
  assert.deepEqual(link.callsOf('set-pinned-order'), [[['a', 'b']]]);
  assert.match(await sessions.frame(), /Last words/);
  await sessions.press('down', 'shift+up');
  await sessions.destroy();
  const projects = await renderView(view('sessions.projects'), {}, link, { width: 100, height: 30 });
  // It starts on the first starred project, past the group's name.
  await projects.press('shift+down');
  await projects.press('down', 'shift+up');
  assert.deepEqual(link.callsOf('set-starred-order')[0], [['p2', 'p1']]);
  await projects.destroy();
});

test('a restart stops, waits until the session ended and resumes', async () => {
  let asked = 0;
  const answers = { 'stop-session': null, 'launch-session': { sessionId: 'a' }, 'get-active-sessions': () => (asked++ ? [] : ['a']) };
  const deps = fakeDeps(answers, [false, true]);
  await restart(deps, session('a'), 1);
  assert.equal(deps.link.calls.length, 0);
  await restart(deps, session('a'), 1);
  assert.equal(deps.link.callsOf('launch-session').length, 1);
  const stuck = fakeDeps({ ...answers, 'get-active-sessions': ['a'] }, [true]);
  await restart(stuck, session('a'), 1);
  assert.match(stuck.dialogs.notices[0] ?? '', /did not stop/);
  assert.equal(stuck.link.callsOf('launch-session').length, 0);
  const odd = fakeDeps({ ...answers, 'get-active-sessions': null }, [true]);
  await restart(odd, session('a'));
  assert.equal(odd.link.callsOf('launch-session').length, 1);
});

test('the brief of a project is read and saved', async () => {
  const link = createFakeLink({ ...store, 'get-project-tree': { projects: [project('p1')] }, 'get-projects': [], 'read-project-file': { ok: true, content: 'Rules', version: 'v1' }, 'save-project-brief': { ok: true } });
  const screen = await renderView(view('sessions.brief'), { projectId: 'p1' }, link, { width: 100, height: 30 });
  assert.match(await screen.frame(), /Rules/);
  await screen.type('!');
  await screen.press('ctrl+s');
  // With the version that was read: a change made since is not written over.
  assert.deepEqual(link.callsOf('save-project-brief'), [['p1', 'Rules!', { file: 'CLAUDE.md', version: 'v1' }]]);
  await screen.press('escape');
  await screen.destroy();
  const bare = createFakeLink({ ...store, 'get-project-tree': { projects: [project('p1')] }, 'get-projects': [], 'read-project-file': { ok: true }, 'save-project-brief': { error: 'Brief must be text' } });
  const empty = await renderView(view('sessions.brief'), { projectId: 'p1' }, bare, { width: 100, height: 30 });
  await empty.press('ctrl+s');
  assert.deepEqual(bare.callsOf('save-project-brief'), [['p1', '', {}]]);
  assert.equal(empty.hosts.dialogs.notice.get()?.text, 'Brief must be text');
  await empty.destroy();
  const gone = await renderView(view('sessions.brief'), {}, createFakeLink({ ...store, 'get-project-tree': { projects: [] }, 'get-projects': [] }));
  assert.match(await gone.frame(), /Loading/);
  await gone.destroy();
});

test('a brief changed on the computer is asked about before it is written over', async () => {
  // The version the file has on disk: a save over another one is refused, and says this one.
  let disk = 'v2';
  let rules = { ok: true, content: 'Rules', version: 'v1' };
  const link = createFakeLink({
    ...store,
    'get-project-tree': { projects: [project('p1')] },
    'get-projects': [],
    'read-project-file': () => rules,
    'save-project-brief': (_id: unknown, _text: unknown, read: unknown) => (JSON.stringify(read) === `{"file":"CLAUDE.md","version":"${disk}"}` ? { ok: true } : { ok: false, code: 'CHANGED', error: 'The file changed on the computer', version: disk }),
  });
  const screen = await renderView(view('sessions.brief'), { projectId: 'p1' }, link, { width: 100, height: 30 });
  const ask = async (choice: string): Promise<void> => {
    await screen.press('ctrl+s');
    const [asked] = screen.hosts.dialogs.asked.get();
    assert.equal(asked?.title, 'The brief changed on the computer');
    await screen.run(() => {
      if (asked.kind === 'pick') asked.answer(choice);
    });
  };
  await screen.type('!');
  await ask('stay');
  assert.match(await screen.frame(), /Rules!/);
  await ask('mine');
  assert.deepEqual(link.callsOf('save-project-brief').at(-1), ['p1', 'Rules!', { file: 'CLAUDE.md', version: 'v2' }]);
  rules = { ok: true, content: 'Theirs', version: 'v3' };
  disk = 'v3';
  await screen.press('ctrl+s');
  await screen.run(() => {
    const [asked] = screen.hosts.dialogs.asked.get();
    if (asked?.kind === 'pick') asked.answer('theirs');
  });
  assert.match(await screen.frame(), /Theirs/);
  await screen.destroy();
});

test('after a save the cursor of the brief stays where it was, also when the computer adds to the text', async () => {
  let saves = 0;
  const link = createFakeLink({
    ...store,
    'get-project-tree': { projects: [project('p1')] },
    'get-projects': [],
    'read-project-file': { ok: true, content: 'first\nsecond', version: 'v1' },
    'save-project-brief': (_id: unknown, text: unknown) => ({ ok: true, content: `${String(text)}\n`, version: `v${++saves + 1}` }),
  });
  const screen = await renderView(view('sessions.brief'), { projectId: 'p1' }, link, { width: 100, height: 30 });
  await screen.press('up', 'end');
  await screen.type('Q1');
  await screen.press('ctrl+s');
  await screen.type('Q2');
  await screen.press('ctrl+s');
  assert.deepEqual(link.callsOf('save-project-brief').at(-1), ['p1', 'firstQ1Q2\nsecond\n', { file: 'CLAUDE.md', version: 'v2' }]);
  await screen.destroy();
});

test('what is typed in the brief while a save is on its way stays', async () => {
  let finish: ((value: unknown) => void) | undefined;
  const link = createFakeLink({
    ...store,
    'get-project-tree': { projects: [project('p1')] },
    'get-projects': [],
    'read-project-file': { ok: true, content: 'Rules', version: 'v1' },
    'save-project-brief': () => new Promise((resolve) => (finish = resolve)),
  });
  const screen = await renderView(view('sessions.brief'), { projectId: 'p1' }, link, { width: 100, height: 30 });
  await screen.type('A');
  await screen.press('ctrl+s');
  await screen.type('B');
  await screen.run(() => finish?.({ ok: true, content: 'RulesA\n', version: 'v2' }));
  assert.match(await screen.frame(), /RulesAB/);
  await screen.destroy();
});

test('a brief that is not there is made, and one that cannot be read is never written over', async () => {
  const of = (read: Record<string, unknown>) => createFakeLink({ ...store, 'get-project-tree': { projects: [project('p1')] }, 'get-projects': [], 'read-project-file': read, 'save-project-brief': { ok: true } });
  const none = of({ ok: false, error: 'no such file', code: 'ENOENT' });
  const screen = await renderView(view('sessions.brief'), { projectId: 'p1' }, none, { width: 100, height: 30 });
  assert.match(await screen.frame(), /Brief/);
  await screen.type('New rules');
  await screen.press('ctrl+s');
  // '' is no file's version: one made meanwhile is not written over.
  assert.deepEqual(none.callsOf('save-project-brief'), [['p1', 'New rules', { file: 'CLAUDE.md', version: '' }]]);
  await screen.destroy();
  const large = of({ ok: false, error: 'File is too large to preview', code: 'PREVIEW_UNAVAILABLE' });
  const refused = await renderView(view('sessions.brief'), { projectId: 'p1' }, large, { width: 100, height: 30 });
  assert.match(await refused.frame(), /Error: File is too large to preview/);
  await refused.press('ctrl+s');
  assert.deepEqual(large.callsOf('save-project-brief'), []);
  await refused.destroy();
});
