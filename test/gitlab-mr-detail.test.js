// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/gitlab/merge-request-detail.ts, merge-request-head.ts and merge-request-notes.ts: the parts of a merge request's
// page (overview, commits, changes, pipelines, jobs) and the timeline made from its discussions (fake glab).
const srcPaths = require('../testing/paths');
const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { rig, ok, refused } = require('../testing/gitlab-mr-rig');

const detail = require(srcPaths.file('src/main/gitlab/merge-request-detail'));
const notes = require(srcPaths.file('src/main/gitlab/merge-request-notes'));
const head = require(srcPaths.file('src/main/gitlab/merge-request-head'));

let current = null;
afterEach(() => {
  current?.stop();
  current = null;
});
const setup = (routes) => {
  current = rig([[/^GET user$/, ok({ username: 'ann' })], ...routes]);
  return current;
};

const ann = { id: 7, username: 'ann', name: 'Ann Lee', avatar_url: 'https://gitlab.com/a.png' };
const bob = { id: 8, username: 'bob', name: 'Bob Ray', avatar_url: null };
const BASE = 'https://gitlab.com';

const note = (id, extra = {}) => ({ id, body: `body ${id}`, author: ann, created_at: '2026-12-01T10:00:00.000Z', updated_at: '2026-12-01T10:00:00.000Z', system: false, resolvable: false, resolved: false, ...extra });

test('system notes are told by their first words', () => {
  const cases = {
    'approved this merge request': 'approved',
    'unapproved this merge request': 'unapproved',
    merged: 'merged',
    'enabled an automatic merge for abc': 'auto-merge',
    closed: 'closed',
    reopened: 'reopened',
    'marked this merge request as **draft**': 'draft',
    'added 2 commits\n\n* abc - x': 'commit',
    'added 1 commit': 'commit',
    'force pushed the branch': 'commit',
    'assigned to @bob': 'assignee',
    'requested review from @bob': 'reviewer',
    'added ~bug label': 'label',
    'removed ~"a b" label': 'label',
    'changed milestone to %1.0': 'milestone',
    'changed title from **a** to **b**': 'title',
    'changed the description': 'description',
    'changed target branch to `dev`': 'branch',
    'resolved all threads': 'resolved',
    'mentioned in issue #4': 'mention',
    'something new': 'other',
    'added a file': 'other',
  };
  for (const [body, type] of Object.entries(cases)) assert.equal(notes.eventType(body), type, body);
});

test('discussions become a timeline of comments, threads and events', () => {
  const discussions = [
    { id: 'aa11bb22', individual_note: true, notes: [note(1)] },
    { id: 'bb22cc33', individual_note: true, notes: [note(2, { system: true, body: 'approved this merge request', author: bob })] },
    {
      id: 'cc33dd44',
      individual_note: false,
      notes: [
        note(3, { resolvable: true, resolved: true, resolved_by: bob, resolved_at: '2026-12-03T00:00:00Z', position: { new_path: 'a.go', old_path: 'a.go', new_line: 12, old_line: null } }),
        note(4, { resolvable: true, resolved: true, author: bob, resolved_by: bob, resolved_at: '2026-12-03T00:00:00Z', created_at: '2026-12-01T11:00:00.000Z', updated_at: '2026-12-01T12:00:00.000Z' }),
      ],
    },
    { id: 'dd44ee55', individual_note: false, notes: [note(5, { resolvable: true, resolved: false }), note(6)] },
    { id: 'ee55ff66', individual_note: false, notes: [note(7), note(8, { system: true })] },
    { id: 'ff66aa77', notes: [] },
    { id: 'aa77bb88', individual_note: false, notes: [note(9, { resolvable: true, resolved: true, position: { old_path: 'gone.go', old_line: 3 } }), note(10, { position: 'x' })] },
    { id: 'bb88cc99', individual_note: false, notes: [note(11, { position: { new_line: 3 } }), note(12)] },
  ];
  const items = notes.timelineOf(discussions, 'ann', BASE);
  assert.deepEqual(
    items.map((item) => [item.kind, item.id]),
    [
      ['note', 'n1'],
      ['event', 'n2'],
      ['thread', 'cc33dd44'],
      ['thread', 'dd44ee55'],
      ['thread', 'ee55ff66'],
      ['thread', 'aa77bb88'],
      ['thread', 'bb88cc99'],
    ],
  );
  assert.deepEqual([items[0].note.mine, items[0].note.edited, items[0].discussionId], [true, false, 'aa11bb22']);
  assert.deepEqual([items[1].type, items[1].actor.username, items[1].body], ['approved', 'bob', 'approved this merge request']);
  const [, , resolved, open, plain, oldSide] = items;
  assert.deepEqual([resolved.resolvable, resolved.resolved, resolved.resolvedBy.username, resolved.resolvedAt, resolved.position], [true, true, 'bob', '2026-12-03T00:00:00Z', { path: 'a.go', oldLine: null, newLine: 12 }]);
  assert.deepEqual([resolved.notes[1].edited, resolved.notes[1].mine], [true, false]);
  assert.deepEqual([open.resolvable, open.resolved, open.resolvedBy, open.resolvedAt, open.position], [true, false, null, null, null]);
  assert.deepEqual([plain.resolvable, plain.resolved], [false, false]);
  assert.deepEqual([oldSide.position, oldSide.resolved, oldSide.resolvedBy], [{ path: 'gone.go', oldLine: 3, newLine: null }, true, null]);
  assert.equal(items[6].position, null, 'a position without a path is no position');
  assert.deepEqual(notes.timelineOf('nope', null, BASE), []);
  assert.equal(notes.noteOf({ created_at: 'x', updated_at: 'y' }, null, BASE).edited, false);
  assert.equal(notes.noteOf({}, 'ann', BASE).mine, false);
});

const mrJson = (extra = {}) => ({
  id: 901,
  iid: 12,
  title: 'Add widgets',
  description: 'Adds **widgets**.',
  state: 'opened',
  draft: false,
  merge_when_pipeline_succeeds: false,
  squash: true,
  force_remove_source_branch: false,
  should_remove_source_branch: true,
  changes_count: '6',
  diverged_commits_count: 2,
  rebase_in_progress: true,
  merge_error: 'x',
  blocking_discussions_resolved: false,
  discussion_locked: true,
  merged_by: null,
  merge_user: bob,
  closed_by: ann,
  user: { can_merge: true },
  subscribed: true,
  source_project_id: 5,
  target_project_id: 6,
  author: ann,
  labels: ['bug'],
  detailed_merge_status: 'not_approved',
  head_pipeline: { id: 9, status: 'failed', web_url: 'https://gitlab.com/p/9' },
  web_url: 'https://gitlab.com/acme/widgets/-/merge_requests/12',
  ...extra,
});

const overviewRoutes = (extra = []) => [
  ...extra,
  [/^GET projects\/acme%2Fwidgets\/merge_requests\/12$/, ok(mrJson())],
  [/^GET projects\/acme%2Fwidgets\/merge_requests\/12\/discussions\?per_page=100&page=1$/, ok([{ id: 'aa11bb22', individual_note: true, notes: [note(1)] }])],
  [/^GET projects\/acme%2Fwidgets\/merge_requests\/12\/approvals$/, ok({ approved: false, approvals_required: 2, approvals_left: 1, approved_by: [{ user: bob }], user_has_approved: false, user_can_approve: true })],
  [/^GET projects\/acme%2Fwidgets\/merge_requests\?iids/, ok([{ iid: 12, labels: [{ name: 'bug', color: '#ff0000', description: 'd' }] }])],
];

test('the overview is the merge request, its timeline and its approvals, read together', async () => {
  const { calls } = setup(overviewRoutes());
  const answer = await detail.detail('/code/w', { iid: 12 });
  assert.equal(answer.ok, true);
  assert.equal(answer.part, 'overview');
  assert.equal(answer.me, 'ann');
  const mr = answer.head;
  assert.deepEqual([mr.iid, mr.description, mr.squash, mr.removeSourceBranch, mr.changesCount, mr.divergedCommits, mr.rebaseInProgress, mr.mergeError, mr.blockingDiscussionsResolved, mr.locked], [12, 'Adds **widgets**.', true, true, 6, 2, true, 'x', false, true]);
  assert.deepEqual([mr.mergedBy.username, mr.closedBy.username, mr.canMerge, mr.subscribed, mr.sourceProjectId, mr.targetProjectId], ['bob', 'ann', true, true, 5, 6]);
  assert.deepEqual(mr.labels, [{ name: 'bug', color: 'ff0000', description: 'd' }], 'the labels with their colours');
  assert.deepEqual(mr.pipeline, { id: 9, status: 'failed', url: 'https://gitlab.com/p/9' });
  assert.equal(mr.mergeability.text, 'It needs approval');
  assert.deepEqual(answer.timeline, { items: answer.timeline.items, truncated: false, error: null });
  assert.equal(answer.timeline.items[0].note.mine, true);
  assert.deepEqual(answer.approvals, { approved: false, required: 2, left: 1, approvedBy: [{ id: 8, username: 'bob', name: 'Bob Ray', avatar: null }], userHasApproved: false, userCanApprove: true });
  assert.deepEqual([answer.remote, answer.fullPath], ['origin', 'acme/widgets']);
  assert.equal(calls.length, 5);
});

test('a missing tier or failing read does not stop the overview', async () => {
  setup([
    [/\/merge_requests\/12$/, ok({ iid: 12, title: 'x', merge_user: null, merged_by: ann })],
    [/discussions/, refused(500, '500 Server Error')],
    [/approvals/, refused(404, '404 Not Found')],
    [/merge_requests\?iids/, ok([{ iid: 12, labels: [] }])],
  ]);
  const answer = await detail.detail('/code/w', { iid: 12, part: 'overview' });
  assert.equal(answer.ok, true);
  assert.deepEqual([answer.approvals, answer.timeline.items, answer.timeline.error], [null, [], '500 Server Error (HTTP 500)']);
  assert.deepEqual([answer.head.labels, answer.head.mergedBy.username, answer.head.blockingDiscussionsResolved, answer.head.changesCount], [[], 'ann', true, 0]);
  current.stop();
  setup([
    [/\/merge_requests\/12$/, ok(null)],
    [/discussions/, ok([])],
    [/approvals/, ok(null)],
    [/merge_requests\?iids/, refused(404, '404 Not Found')],
  ]);
  const bare = await detail.detail('/code/w', { iid: 12 });
  assert.deepEqual([bare.ok, bare.head.title, bare.approvals.required], [true, '', 0]);
  current.stop();
  setup([
    [/\/merge_requests\/12$/, refused(404, '404 Not Found')],
    [/./, ok([])],
  ]);
  assert.deepEqual([(await detail.detail('/code/w', { iid: 12 })).code, (await detail.detail('/code/w', { iid: 12 })).fullPath], ['not-found', 'acme/widgets']);
});

test('a long discussion is read page after page up to the most pages, and says it was cut', async () => {
  let page = 0;
  setup(
    overviewRoutes([
      [
        /discussions/,
        () => {
          page++;
          return ok([{ id: `aa11bb2${page}`, individual_note: true, notes: [note(page)] }], { 'X-Next-Page': String(page + 1) });
        },
      ],
    ]),
  );
  const answer = await detail.detail('/code/w', { iid: 12 });
  assert.deepEqual([answer.timeline.items.length, answer.timeline.truncated], [detail.MAX_PAGES, true]);
});

test('the commits, the changed files and the pipelines are parts of their own', async () => {
  setup([
    [
      /\/commits\?per_page=100&page=1$/,
      ok([
        { id: 'a'.repeat(40), short_id: 'aaaaaaaa', title: 't', message: 'm', author_name: 'Ann', authored_date: '2026-12-01T10:00:00Z', web_url: 'https://gitlab.com/c' },
        { id: 'b'.repeat(40), created_at: '2026-12-02' },
      ]),
    ],
    [
      /\/diffs\?per_page=100&page=1$/,
      ok([
        { new_path: 'a.go', old_path: 'a.go', diff: '@@ -1,2 +1,2 @@\n-old\n+new\n same\n', new_file: false },
        { new_path: 'b.go', old_path: 'b.go', diff: '', new_file: true },
        { new_path: 'c.go', old_path: 'c.go', diff: '', deleted_file: true, too_large: true },
        { new_path: 'd.go', old_path: 'e.go', diff: '', renamed_file: true, collapsed: true },
        { new_path: '', old_path: 'z.go', diff: '\n' },
      ]),
    ],
    [/\/pipelines\?per_page=50$/, ok([{ id: 9, iid: 4, status: 'success', ref: 'refs/merge-requests/12/merge', sha: 's', source: 'merge_request_event', created_at: '2026-12-01', updated_at: '2026-12-02', web_url: 'https://gitlab.com/p/9' }, { id: 8 }, 'junk'])],
  ]);
  const log = await detail.detail('/code/w', { iid: 12, part: 'commits' });
  assert.deepEqual(
    log.commits.map((c) => [c.shortId, c.title, c.authorName, c.authoredAt, c.url]),
    [
      ['aaaaaaaa', 't', 'Ann', '2026-12-01T10:00:00Z', 'https://gitlab.com/c'],
      ['bbbbbbbb', '', '', '2026-12-02', null],
    ],
  );
  const files = await detail.detail('/code/w', { iid: 12, part: 'changes' });
  assert.deepEqual(
    files.files.map((f) => [f.path, f.oldPath, f.status, f.insertions, f.deletions, f.tooLarge, f.collapsed]),
    [
      ['a.go', 'a.go', 'modified', 1, 1, false, false],
      ['b.go', 'b.go', 'added', 0, 0, false, false],
      ['c.go', 'c.go', 'deleted', 0, 0, true, false],
      ['d.go', 'e.go', 'renamed', 0, 0, false, true],
      ['z.go', 'z.go', 'modified', 0, 0, false, false],
    ],
  );
  assert.equal(files.truncated, false);
  const pipes = await detail.detail('/code/w', { iid: 12, part: 'pipelines' });
  assert.deepEqual(
    pipes.pipelines.map((p) => [p.id, p.iid, p.status, p.source]),
    [[9, 4, 'success', 'merge_request_event']],
  );
});

test('an older GitLab without the diffs endpoint gives its changes the old way, and any other failure stops', async () => {
  setup([
    [/\/diffs/, refused(404, '404 Not Found')],
    [/\/changes$/, ok({ changes: [{ new_path: 'a.go', diff: '+x\n' }], overflow: true })],
  ]);
  const old = await detail.detail('/code/w', { iid: 12, part: 'changes' });
  assert.deepEqual([old.files.map((f) => f.path), old.truncated], [['a.go'], true]);
  current.stop();
  setup([
    [/\/diffs/, refused(404, '404 Not Found')],
    [/\/changes$/, refused(404, '404 Not Found')],
  ]);
  assert.equal((await detail.detail('/code/w', { iid: 12, part: 'changes' })).code, 'not-found');
  current.stop();
  setup([[/\/diffs/, refused(403, '403 Forbidden')]]);
  assert.equal((await detail.detail('/code/w', { iid: 12, part: 'changes' })).code, 'forbidden');
  current.stop();
  setup([
    [/\/changes$/, ok(null)],
    [/\/diffs/, refused(404, '404 Not Found')],
  ]);
  assert.deepEqual((await detail.detail('/code/w', { iid: 12, part: 'changes' })).files, []);
  current.stop();
  setup([
    [/commits/, refused(500, '500 Server Error')],
    [/pipelines/, refused(500, '500 Server Error')],
  ]);
  assert.equal((await detail.detail('/code/w', { iid: 12, part: 'commits' })).code, 'glab-failed');
  assert.equal((await detail.detail('/code/w', { iid: 12, part: 'pipelines' })).code, 'glab-failed');
});

test('the jobs of a pipeline, a hundred at a time, and what is not a request is refused', async () => {
  setup([
    [
      /pipelines\/9\/jobs\?per_page=100&page=1$/,
      ok([
        { id: 1, name: 'test', stage: 'test', status: 'success', allow_failure: false, duration: 12.5, web_url: 'https://gitlab.com/j/1' },
        { id: 2, name: 'lint', stage: 'x', status: 'failed', allow_failure: true },
      ]),
    ],
    [/pipelines\/10\/jobs/, refused(404, '404 Not Found')],
  ]);
  const answer = await detail.detail('/code/w', { part: 'jobs', pipeline: 9 });
  assert.deepEqual(
    answer.jobs.map((job) => [job.id, job.name, job.status, job.allowFailure, job.duration, job.url]),
    [
      [1, 'test', 'success', false, 12.5, 'https://gitlab.com/j/1'],
      [2, 'lint', 'failed', true, null, null],
    ],
  );
  assert.equal(answer.pipeline, 9);
  assert.equal((await detail.detail('/code/w', { part: 'jobs', pipeline: 10 })).code, 'not-found');
  assert.deepEqual(await detail.detail('/code/w', { part: 'jobs', iid: 12 }), { error: 'Not a pipeline', code: 'bad-request' });
  for (const iid of [0, -1, 1.5, '12', null, undefined]) assert.deepEqual(await detail.detail('/code/w', { iid }), { error: 'Not a merge request', code: 'bad-request' }, String(iid));
  assert.deepEqual(await detail.detail('/code/w', { iid: 12, part: 'files' }), { error: 'Not a part of a merge request', code: 'bad-request' });
  assert.deepEqual(await detail.detail('/code/w'), { error: 'Not a merge request', code: 'bad-request' });
  current.stop();
  current = rig([], { remoteUrl: '/local.git' });
  assert.equal((await detail.detail('/code/w', { iid: 12 })).code, 'no-project');
  assert.equal(head.countLines('+a\n-b\n+c').insertions, 2);
});
