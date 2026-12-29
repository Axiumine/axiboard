// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A project's choices and questions (shared/src/project-questions.ts).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');

const { branchHelp, busyNote, cliChoices, cwdChoices, detachQuestion, folderDetail, isRemoveProjectWord, listLines, markDoneQuestion, projectBranchName, projectCwdChoices, REMOVE_PROJECT_WORD, removeProjectQuestion, runningWorkLines, trackCwdChoices, trackDoneQuestion } = require(
  srcPaths.file('shared/src/project-questions'),
);

const track = (id, extra = {}) => ({ id, name: id, status: 'active', cwd: null, cli: null, sessions: [], ...extra });

const project = (extra = {}) => ({
  id: 'p1',
  name: 'Web',
  root: '/Users/alex/Axiboard/web',
  status: 'active',
  snoozedUntil: null,
  defaultCwd: null,
  folders: [
    { path: '/code/app', mode: 'in-place' },
    { path: '/Users/alex/Axiboard/web/repos/api', mode: 'worktree', sourcePath: '/code/api', branch: 'web' },
  ],
  tracks: [],
  schedules: [],
  sessions: [],
  ...extra,
});

const schedule = (name, extra = {}) => ({
  id: name,
  name,
  prompt: 'x',
  projectId: 'p1',
  trackId: null,
  cwd: null,
  every: 'day',
  atHour: 9,
  atMinute: 0,
  weekday: null,
  cron: null,
  cli: null,
  enabled: true,
  lastRunAt: null,
  ...extra,
});

const nothing = { sessions: [], tasks: [] };

test('sessions start in the project folder, an attached folder, or a folder set elsewhere', () => {
  assert.deepEqual(projectCwdChoices(project()), [
    { key: '', label: 'Project folder (web)' },
    { key: '/code/app', label: 'app' },
    { key: '/Users/alex/Axiboard/web/repos/api', label: 'api' },
  ]);
  assert.ok(
    projectCwdChoices(project({ defaultCwd: '/code/app/src' }))
      .map((c) => c.key)
      .includes('/code/app/src'),
    '/code/app/src',
  );
});

test('a track starts where the project does, or in the project folder when the default is elsewhere', () => {
  assert.deepEqual(trackCwdChoices(project(), track('t1')).slice(0, 2), [
    { key: '', label: 'Project default (web)' },
    { key: '/code/app', label: 'app' },
  ]);
  assert.deepEqual(trackCwdChoices(project({ defaultCwd: '/code/app' }), track('t1')).slice(0, 3), [
    { key: '', label: 'Project default (app)' },
    { key: '/Users/alex/Axiboard/web', label: 'Project folder (web)' },
    { key: '/code/app', label: 'app' },
  ]);
});

test("a track's CLI: ask each time, the enabled ones, and one that is gone", () => {
  const harnesses = [
    { id: 'claude', label: 'Claude', enabled: true },
    { id: 'codex', label: 'Codex', enabled: false },
  ];
  assert.deepEqual(cliChoices(harnesses, null), [
    { key: '', label: 'Ask each time' },
    { key: 'claude', label: 'Claude' },
  ]);
  assert.deepEqual(
    cliChoices(harnesses, 'codex').map((c) => c.key),
    ['', 'claude', 'codex'],
  );
  assert.deepEqual(
    cliChoices(undefined, null).map((c) => c.key),
    ['', 'claude'],
  );
});

test('the worktree branch is the shared name, else the slug, unless each worktree names its own', () => {
  assert.equal(projectBranchName({ slug: 'web' }), 'web');
  assert.equal(projectBranchName({ slug: 'web', branchName: 'feat/web' }), 'feat/web');
  assert.equal(projectBranchName({ slug: 'web', sharedBranch: false, branchName: 'feat/web' }), null);
  assert.equal(branchHelp(true), 'Every new worktree checks out this branch.');
  assert.equal(branchHelp(false), 'Each worktree names its own branch when you attach it.');
});

test('a folder says its branch and state, then where it lives or came from', () => {
  const [inPlace, worktree] = project().folders;
  assert.equal(folderDetail(inPlace, { git: true, branch: 'main', dirty: true }), 'on main · modified · /code/app');
  assert.equal(folderDetail(inPlace, { git: false }), '/code/app');
  assert.equal(folderDetail(inPlace, null), '/code/app');
  assert.equal(folderDetail(worktree, { git: true, branch: 'web', dirty: false }), 'on web · from /code/api');
});

test('marking done asks only when something stops, pauses or can be deleted', () => {
  assert.equal(markDoneQuestion(project(), { running: nothing, schedules: [], worktrees: [] }), null);

  const running = {
    sessions: [
      { sessionId: 's1', title: 'Fix login', busy: true },
      { sessionId: 's2', title: 'Docs', busy: false },
    ],
    tasks: [{ projectPath: '/code/app', label: 'dev' }],
  };
  assert.deepEqual(runningWorkLines(running), ['Fix login · working', 'Docs', 'dev']);
  assert.equal(busyNote(running), '1 session is mid-turn; stopping interrupts work in progress.');

  const q = markDoneQuestion(project(), {
    running,
    schedules: [schedule('Nightly')],
    worktrees: [{ path: '/Users/alex/Axiboard/web/repos/api', branch: 'web', dirty: true }],
  });
  assert.equal(q.title, 'Mark Web as done?');
  assert.equal(q.deleteLabel, 'Mark as done and delete worktree');
  assert.ok(q.message.includes('Stops now:\n1 session is mid-turn'), 'Stops now:\n1 session is mid-turn');
  assert.ok(q.message.includes('• Fix login · working'), '• Fix login · working');
  assert.ok(q.message.includes('Pauses until reopened:\n• Nightly'), 'Pauses until reopened:\n• Nightly');
  assert.ok(q.message.includes('Worktree:\n• api · web · uncommitted changes'), 'Worktree:\n• api · web · uncommitted changes');
  assert.ok(q.message.includes('It has uncommitted changes. Deleting loses them.'), 'It has uncommitted changes. Deleting loses them.');

  const two = markDoneQuestion(project(), {
    running: nothing,
    schedules: [],
    worktrees: [
      { path: '/a', branch: '', dirty: false },
      { path: '/b', branch: 'x', dirty: true },
    ],
  });
  assert.equal(two.deleteLabel, 'Mark as done and delete worktrees');
  assert.ok(two.message.includes('1 of them has uncommitted changes.'), '1 of them has uncommitted changes.');
  assert.ok(!two.message.includes('Stops now'), 'Stops now');
});

test('long lists are cut, and the questions for tracks and folders say what stays', () => {
  assert.equal(listLines(['a', 'b', 'c'], 2), '• a\n• b\n+ 1 more');
  assert.equal(trackDoneQuestion(track('t1', { name: 'API' }), [schedule('a', { trackId: 't1' }), schedule('b', { trackId: 't1', enabled: false }), schedule('c')]), '1 scheduled task in it will pause until the track is reopened.');
  assert.equal(trackDoneQuestion(track('t2'), [schedule('a', { trackId: 't1' })]), null);
  const [inPlace, worktree] = project().folders;
  assert.deepEqual(detachQuestion(project(), inPlace), {
    title: 'Detach app from Web?',
    message: 'New sessions of the project stop working in it. Nothing on disk changes.\n\n/code/app',
  });
  assert.ok(detachQuestion(project(), worktree).message.includes('the branch web and its commits stay'), 'the branch web and its commits stay');
});

test("a track can name any of three CLIs, in the desktop's order", () => {
  const harnesses = [
    { id: 'claude', label: 'Claude', enabled: true },
    { id: 'codex', label: 'Codex', enabled: true },
    { id: 'opencode', label: 'OpenCode', enabled: true },
  ];
  assert.deepEqual(cliChoices(harnesses, null), [
    { key: '', label: 'Ask each time' },
    { key: 'claude', label: 'Claude' },
    { key: 'codex', label: 'Codex' },
    { key: 'opencode', label: 'OpenCode' },
  ]);
});

test('a project is removed only once the word is typed, in any case and with spaces around it', () => {
  assert.equal(REMOVE_PROJECT_WORD, 'delete');
  for (const ok of ['delete', 'DELETE', ' Delete ']) assert.equal(isRemoveProjectWord(ok), true);
  for (const no of ['', 'delet', 'deleted', 'remove', 'yes', 'de lete', null, undefined]) assert.equal(isRemoveProjectWord(no), false);
});

test('removing a project says what stays and what to type', () => {
  const q = removeProjectQuestion(project());
  assert.equal(q.title, 'Remove Web from Axiboard?');
  assert.ok(q.message.includes('/Users/alex/Axiboard/web'), '/Users/alex/Axiboard/web');
  assert.ok(q.message.includes('the activity of its agents and the jobs of its software factory'), 'the activity of its agents and the jobs of its software factory');
  assert.ok(q.message.includes('Type delete to confirm.'), 'Type delete to confirm.');
});

test('what has no name, branch or folder is said without one', () => {
  assert.equal(projectCwdChoices(project({ root: '/', folders: [] }))[0].label, 'Project folder (/)');
  assert.equal(projectBranchName({ slug: '' }), null);
  assert.equal(folderDetail({ path: '/w', mode: 'worktree' }, null), 'on  · from ');
  assert.equal(folderDetail({ path: '/w', mode: 'worktree', sourcePath: '/code/api', branch: 'x' }, { git: true, dirty: true }), 'on x · modified · from /code/api');
  assert.ok(detachQuestion(project(), { path: '/w', mode: 'worktree' }).message.includes('its branch and commits stay'));
});

test('the counts read right for none, one and several', () => {
  const working = (id, busy) => ({ sessionId: id, title: id, busy });
  assert.equal(busyNote(nothing), '');
  assert.equal(busyNote({ sessions: [working('a', true), working('b', true)], tasks: [] }), '2 sessions are mid-turn; stopping interrupts work in progress.');
  assert.equal(trackDoneQuestion(track('t1'), [schedule('a', { trackId: 't1' }), schedule('b', { trackId: 't1' })]), '2 scheduled tasks in it will pause until the track is reopened.');
  const tree = (path, dirty) => ({ path, branch: 'x', dirty });
  const clean = markDoneQuestion(project(), { running: nothing, schedules: [], worktrees: [tree('/a', false)] });
  assert.ok(!clean.message.includes('uncommitted'));
  const several = markDoneQuestion(project(), { running: nothing, schedules: [], worktrees: [tree('/a', true), tree('/b', true), tree('/c', false)] });
  assert.ok(several.message.includes('2 of them have uncommitted changes.'));
  const running = markDoneQuestion(project(), { running: { sessions: [working('a', false)], tasks: [] }, schedules: [], worktrees: [] });
  assert.equal(running.deleteLabel, null);
  assert.ok(running.message.includes('Stops now:\n• a'));
});

test('the folders a session can start in are listed once, with one that is attached no more', () => {
  const folders = [{ path: '/code/app' }, { path: '/code/lib' }];
  assert.deepEqual(cwdChoices({ folders }, '/gone/site', 'Default', [{ key: '/code/lib', label: 'The library' }]), [
    { key: '', label: 'Default' },
    { key: '/code/lib', label: 'The library' },
    { key: '/code/app', label: 'app' },
    { key: '/gone/site', label: '/gone/site' },
  ]);
  assert.deepEqual(cwdChoices({ folders: [] }, null, 'Default'), [{ key: '', label: 'Default' }]);
});
