// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/issue-edits.ts: every change to an issue is one fixed gh api graphql call, its texts only in the variables on stdin.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const pr = require(srcPaths.file('pull-requests'));
const prEdits = require(srcPaths.file('pull-request-edits'));
const edits = require(srcPaths.file('issue-edits'));

const DIR = '/code/widgets';
const GRAPHQL = ['api', 'graphql', '--hostname', 'github.com', '--input', '-'];
const REMOTES = { remoteList: async () => [{ name: 'origin', url: 'git@github.com:acme/widgets.git' }], configListIncludes: async () => [] };
const done = { code: 0, stderr: '', stdout: JSON.stringify({ data: { done: { clientMutationId: null } } }) };

/** gh stand-in: every call is kept as { args, opts, input }; `logged` holds what pr.info was given. */
function setup(answer = () => done, git = REMOTES) {
  const calls = [];
  const logged = [];
  pr.init({
    git,
    log: { info: (...args) => logged.push(args) },
    runGh: async (args, opts = {}) => {
      calls.push({ args, opts, input: opts.input ? JSON.parse(opts.input) : null });
      return answer(args, opts, calls.length);
    },
  });
  return { calls, logged };
}

const errors =
  (...messages) =>
  () => ({ code: 0, stderr: '', stdout: JSON.stringify({ errors: messages.map((message) => ({ message })), data: null }) });

// One valid change of every kind, the mutation it must run, the variables it must send and the sentence it answers with.
const CASES = [
  [
    { kind: 'create', repositoryId: 'R_1', title: '  New bug  ', body: 'It **breaks**', labelIds: ['L_1'], assigneeIds: ['U_1', 'U_2'], milestoneId: 'M_1' },
    'createIssue',
    { repositoryId: 'R_1', title: 'New bug', body: 'It **breaks**', labelIds: ['L_1'], assigneeIds: ['U_1', 'U_2'], milestoneId: 'M_1' },
    'Issue created.',
  ],
  [{ kind: 'create', repositoryId: 'R_1', title: 'Bare' }, 'createIssue', { repositoryId: 'R_1', title: 'Bare', body: null, labelIds: [], assigneeIds: [], milestoneId: null }, 'Issue created.'],
  [{ kind: 'create', repositoryId: 'R_1', title: 'Empty body', body: '', labelIds: null, milestoneId: null }, 'createIssue', { repositoryId: 'R_1', title: 'Empty body', body: null, labelIds: [], assigneeIds: [], milestoneId: null }, 'Issue created.'],
  [{ kind: 'title', issueId: 'I_3', title: '  Renamed ' }, 'updateIssue(input: { id: $issueId, title: $title })', { issueId: 'I_3', title: 'Renamed' }, 'Title saved.'],
  [{ kind: 'body', issueId: 'I_3', body: '' }, 'updateIssue(input: { id: $issueId, body: $body })', { issueId: 'I_3', body: '' }, 'Description saved.'],
  [{ kind: 'body', issueId: 'I_3', body: '  keep   spaces  ' }, 'updateIssue(input: { id: $issueId, body: $body })', { issueId: 'I_3', body: '  keep   spaces  ' }, 'Description saved.'],
  [{ kind: 'milestone', issueId: 'I_3', milestoneId: 'M_2' }, 'updateIssue(input: { id: $issueId, milestoneId: $milestoneId })', { issueId: 'I_3', milestoneId: 'M_2' }, 'Milestone saved.'],
  [{ kind: 'milestone', issueId: 'I_3' }, 'milestoneId: $milestoneId', { issueId: 'I_3', milestoneId: null }, 'Milestone removed.'],
  [{ kind: 'milestone', issueId: 'I_3', milestoneId: null }, 'milestoneId: $milestoneId', { issueId: 'I_3', milestoneId: null }, 'Milestone removed.'],
  [{ kind: 'close', issueId: 'I_3', reason: 'COMPLETED' }, 'closeIssue(input: { issueId: $issueId, stateReason: $reason })', { issueId: 'I_3', reason: 'COMPLETED' }, 'Issue closed.'],
  [{ kind: 'close', issueId: 'I_3', reason: 'NOT_PLANNED' }, 'closeIssue', { issueId: 'I_3', reason: 'NOT_PLANNED' }, 'Issue closed as not planned.'],
  [{ kind: 'reopen', issueId: 'I_3' }, 'reopenIssue', { issueId: 'I_3' }, 'Issue reopened.'],
  [{ kind: 'comment', issueId: 'I_3', body: 'Thanks!' }, 'addComment(input: { subjectId: $issueId, body: $body })', { issueId: 'I_3', body: 'Thanks!' }, 'Comment added.'],
  [{ kind: 'comment-edit', type: 'issue', id: 'IC_1', body: 'Fixed' }, 'updateIssueComment', { id: 'IC_1', body: 'Fixed' }, 'Comment saved.'],
  [{ kind: 'comment-delete', type: 'issue', id: 'IC_1' }, 'deleteIssueComment', { id: 'IC_1' }, 'Comment deleted.'],
  [{ kind: 'comment-hide', id: 'IC_1', reason: 'SPAM' }, 'minimizeComment', { id: 'IC_1', reason: 'SPAM' }, 'Comment hidden.'],
  [{ kind: 'comment-unhide', id: 'IC_1' }, 'unminimizeComment', { id: 'IC_1' }, 'Comment shown again.'],
  [{ kind: 'react', subjectId: 'I_3', content: 'HEART' }, 'addReaction', { subjectId: 'I_3', content: 'HEART' }, ''],
  [{ kind: 'unreact', subjectId: 'I_3', content: 'HEART' }, 'removeReaction', { subjectId: 'I_3', content: 'HEART' }, ''],
  [{ kind: 'labels', issueId: 'I_3', add: ['L_1', 'L_2'], remove: [] }, 'addLabelsToLabelable(input: { labelableId: $issueId, labelIds: $add }) @include(if: $adding)', { issueId: 'I_3', add: ['L_1', 'L_2'], remove: [], adding: true, removing: false }, 'Labels saved.'],
  [{ kind: 'labels', issueId: 'I_3', add: [], remove: ['L_3'] }, 'removeLabelsFromLabelable(input: { labelableId: $issueId, labelIds: $remove }) @include(if: $removing)', { issueId: 'I_3', add: [], remove: ['L_3'], adding: false, removing: true }, 'Labels saved.'],
  [{ kind: 'assignees', issueId: 'I_3', add: ['U_1'], remove: ['U_2'] }, 'addAssigneesToAssignable(input: { assignableId: $issueId, assigneeIds: $add }) @include(if: $adding)', { issueId: 'I_3', add: ['U_1'], remove: ['U_2'], adding: true, removing: true }, 'Assignees saved.'],
  [{ kind: 'assignees', issueId: 'I_3', add: [], remove: ['U_2'] }, 'removeAssigneesFromAssignable(input: { assignableId: $issueId, assigneeIds: $remove })', { issueId: 'I_3', add: [], remove: ['U_2'], adding: false, removing: true }, 'Assignees saved.'],
  [{ kind: 'lock', issueId: 'I_3', reason: 'TOO_HEATED' }, 'lockLockable(input: { lockableId: $issueId, lockReason: $reason })', { issueId: 'I_3', reason: 'TOO_HEATED' }, 'Conversation locked.'],
  [{ kind: 'lock', issueId: 'I_3' }, 'lockLockable', { issueId: 'I_3', reason: null }, 'Conversation locked.'],
  [{ kind: 'unlock', issueId: 'I_3' }, 'unlockLockable(input: { lockableId: $issueId })', { issueId: 'I_3' }, 'Conversation unlocked.'],
  [{ kind: 'pin', issueId: 'I_3' }, 'pinIssue(input: { issueId: $issueId })', { issueId: 'I_3' }, 'Issue pinned.'],
  [{ kind: 'unpin', issueId: 'I_3' }, 'unpinIssue(input: { issueId: $issueId })', { issueId: 'I_3' }, 'Issue unpinned.'],
  [{ kind: 'delete', issueId: 'I_3', confirmed: true }, 'deleteIssue(input: { issueId: $issueId })', { issueId: 'I_3' }, 'Issue deleted.'],
];

test('every change is one fixed gh api graphql call, its texts only in the variables on stdin', async () => {
  for (const [params, mutation, variables, message] of CASES) {
    const { calls } = setup();
    const result = await edits.edit(DIR, { remote: 'origin', ...params });
    assert.deepEqual(result, { ok: true, kind: params.kind, message, result: { done: { clientMutationId: null } } }, params.kind);
    assert.equal(calls.length, 1, params.kind);
    assert.deepEqual(calls[0].args, GRAPHQL, params.kind);
    assert.match(calls[0].input.query, /^mutation\(/, params.kind);
    assert.ok(calls[0].input.query.includes(mutation), `${params.kind}: ${mutation}`);
    assert.deepEqual(calls[0].input.variables, variables, params.kind);
    assert.equal(calls[0].opts.timeoutMs, pr.ACTION_TIMEOUT_MS, params.kind);
    assert.deepEqual(Object.keys(calls[0].input).sort(), ['query', 'variables'], params.kind);
  }
});

test("every kind has a case, and the comments' and reactions' kinds are the Pull Requests' own", () => {
  assert.deepEqual([...new Set(CASES.map(([params]) => params.kind))].sort(), Object.keys(edits.KINDS).sort());
  for (const name of ['comment-edit', 'comment-delete', 'comment-hide', 'comment-unhide', 'react', 'unreact']) assert.equal(edits.KINDS[name], prEdits.KINDS[name], name);
  assert.deepEqual(edits.CLOSE_REASONS, ['COMPLETED', 'NOT_PLANNED']);
  assert.deepEqual(edits.LOCK_REASONS, ['OFF_TOPIC', 'RESOLVED', 'SPAM', 'TOO_HEATED']);
});

test("texts never reach gh's arguments, and the answer of a creation holds the issue made", async () => {
  const created = { createIssue: { issue: { id: 'I_9', number: 9, url: 'https://github.com/acme/widgets/issues/9' } } };
  const { calls, logged } = setup(() => ({ code: 0, stderr: '', stdout: JSON.stringify({ data: created }) }));
  const result = await edits.edit(DIR, { kind: 'create', repositoryId: 'R_1', title: 'Secret title $(touch x)', body: '--evil "quoted"' });
  assert.deepEqual(result, { ok: true, kind: 'create', message: 'Issue created.', result: created });
  assert.deepEqual(calls[0].args, GRAPHQL);
  assert.ok(!JSON.stringify(calls[0].args).includes('Secret'));
  assert.equal(calls[0].input.variables.title, 'Secret title $(touch x)');
  assert.ok(!calls[0].input.query.includes('Secret'));
  assert.deepEqual(logged, [['[issues]', 'create', 'acme/widgets']]);
});

test('the remote that is named is the repository changed', async () => {
  const two = {
    remoteList: async () => [
      { name: 'origin', url: 'git@github.com:acme/widgets.git' },
      { name: 'fork', url: 'https://github.com/dev/widgets.git' },
    ],
    configListIncludes: async () => [],
  };
  const { logged } = setup(() => done, two);
  assert.equal((await edits.edit(DIR, { kind: 'pin', issueId: 'I_3', remote: 'fork' })).ok, true);
  assert.equal((await edits.edit(DIR, { kind: 'pin', issueId: 'I_3' })).ok, true);
  assert.deepEqual(logged, [
    ['[issues]', 'pin', 'dev/widgets'],
    ['[issues]', 'pin', 'acme/widgets'],
  ]);
});

const BAD = [
  [undefined, 'Unknown issue change: undefined'],
  [{}, 'Unknown issue change: undefined'],
  [null, 'Nothing to change'],
  ['title', 'Nothing to change'],
  [[{ kind: 'pin' }], 'Nothing to change'],
  [{ kind: 'merge' }, 'Unknown issue change: merge'],
  [{ kind: 'rerun', runId: 5 }, 'Unknown issue change: rerun'],
  [{ kind: 'constructor' }, 'Unknown issue change: constructor'],
  [{ kind: '__proto__' }, 'Unknown issue change: __proto__'],
  [{ kind: 'reopen', issueId: 'I_3', title: 'x' }, 'A reopen change takes no title'],
  [{ kind: 'reopen', issueId: 'I_3', constructor: 'x' }, 'A reopen change takes no constructor'],
  [{ kind: 'title', issueId: 'I_3' }, 'A title change needs title'],
  [{ kind: 'title', title: 'x' }, 'A title change needs issueId'],
  [{ kind: 'close', issueId: 'I_3' }, 'A close change needs reason'],
  [{ kind: 'title', issueId: 'I_3', title: '' }, 'Not a valid title'],
  [{ kind: 'title', issueId: 'I_3', title: '   ' }, 'Not a valid title'],
  [{ kind: 'title', issueId: 'I_3', title: 'two\nlines' }, 'Not a valid title'],
  [{ kind: 'title', issueId: 'I_3', title: 'x'.repeat(257) }, 'Not a valid title'],
  [{ kind: 'title', issueId: 'I_3', title: 5 }, 'Not a valid title'],
  [{ kind: 'title', issueId: 'bad id!', title: 'x' }, 'Not a valid issueId'],
  [{ kind: 'title', issueId: 7, title: 'x' }, 'Not a valid issueId'],
  [{ kind: 'body', issueId: 'I_3', body: 'x'.repeat(65537) }, 'Not a valid body'],
  [{ kind: 'comment', issueId: 'I_3', body: '   ' }, 'Not a valid body'],
  [{ kind: 'close', issueId: 'I_3', reason: 'DUPLICATE' }, 'Not a valid reason'],
  [{ kind: 'lock', issueId: 'I_3', reason: 'BORED' }, 'Not a valid reason'],
  [{ kind: 'create', repositoryId: 'R_1', title: 'x', labelIds: 'L_1' }, 'Not a valid labelIds'],
  [{ kind: 'create', repositoryId: 'R_1', title: 'x', assigneeIds: ['U_1', 'bad id'] }, 'Not a valid assigneeIds'],
  [{ kind: 'create', repositoryId: 'R_1', title: 'x', labelIds: Array.from({ length: 101 }, (_, i) => `L_${i}`) }, 'Not a valid labelIds'],
  [{ kind: 'create', repositoryId: 'R_1', title: 'x', milestoneId: '' }, 'Not a valid milestoneId'],
  [{ kind: 'labels', issueId: 'I_3', add: [], remove: [] }, 'Nothing to change.'],
  [{ kind: 'assignees', issueId: 'I_3', add: [], remove: [] }, 'Nothing to change.'],
  [{ kind: 'labels', issueId: 'I_3', add: 'L_1', remove: [] }, 'Not a valid add'],
  [{ kind: 'delete', issueId: 'I_3', confirmed: false }, 'Deleting an issue needs confirming.'],
  [{ kind: 'delete', issueId: 'I_3', confirmed: 'yes' }, 'Not a valid confirmed'],
  [{ kind: 'delete', issueId: 'I_3' }, 'A delete change needs confirmed'],
];

test('a change that is not valid is refused as a bad request, before gh runs', async () => {
  const { calls } = setup();
  for (const [params, error] of BAD) {
    assert.deepEqual(await edits.edit(DIR, params), { error, code: 'bad-request' }, JSON.stringify(params));
  }
  assert.deepEqual(calls, []);
});

test('checkParams gives the kind and its fields, or the first refusal', () => {
  const ok = edits.checkParams({ kind: 'lock', issueId: 'I_3', remote: 'origin' });
  assert.equal(ok.spec, edits.KINDS.lock);
  assert.deepEqual(ok.fields, { issueId: 'I_3' });
  assert.deepEqual(edits.checkParams({ kind: 'close', issueId: 'I_3', reason: 'NOT_PLANNED' }).fields, { issueId: 'I_3', reason: 'NOT_PLANNED' });
  assert.deepEqual(edits.checkParams({ kind: 'labels', issueId: 'I_3', add: [], remove: [] }), { error: 'Nothing to change.' });
  assert.deepEqual(edits.checkParams({ kind: 'nothing' }), { error: 'Unknown issue change: nothing' });
});

test("an optional field left null or out is dropped, and the kind's own default stands in", () => {
  assert.deepEqual(edits.checkParams({ kind: 'create', repositoryId: 'R_1', title: 'x', body: null, labelIds: undefined }).fields, { repositoryId: 'R_1', title: 'x' });
  assert.equal(edits.KINDS.milestone.variables({ issueId: 'I_3' }).milestoneId, null);
  assert.equal(edits.KINDS.lock.variables({ issueId: 'I_3' }).reason, null);
  assert.equal(edits.KINDS.delete.done({}), 'Issue deleted.');
});

test('what GitHub refuses is put in plainer words where it helps, and shown as GitHub words it otherwise', async () => {
  setup(errors("Could not resolve to a node with the global id of 'I_9'."));
  assert.deepEqual(await edits.edit(DIR, { kind: 'comment', issueId: 'I_9', body: 'x' }), {
    error: 'GitHub no longer has it: it may have been deleted meanwhile. Refresh to see the issue as it is now.',
    code: 'not-found',
  });
  setup(errors('SomeUser must have admin rights to Repository.'));
  assert.deepEqual(await edits.edit(DIR, { kind: 'delete', issueId: 'I_3', confirmed: true }), { error: 'Only a repository admin can delete an issue.', code: 'gh-failed' });
  setup(errors('You are not permitted to delete this issue'));
  assert.deepEqual(await edits.edit(DIR, { kind: 'delete', issueId: 'I_3', confirmed: true }), { error: 'Only a repository admin can delete an issue.', code: 'gh-failed' });
  setup(errors('Issues are disabled for this repo'));
  assert.deepEqual(await edits.edit(DIR, { kind: 'pin', issueId: 'I_3' }), { error: 'Issues are disabled for this repo', code: 'gh-failed' });
  setup(() => ({ code: 4, stdout: '', stderr: 'gh auth login' }));
  assert.equal((await edits.edit(DIR, { kind: 'pin', issueId: 'I_3' })).code, 'gh-auth');
  setup(() => ({ code: 0, stdout: 'not json', stderr: '' }));
  assert.equal((await edits.edit(DIR, { kind: 'pin', issueId: 'I_3' })).code, 'gh-failed');
});

test('editFailure rewords two refusals and gives every other one back as it is', () => {
  const other = { error: 'Something else', code: 'gh-failed', remote: 'origin' };
  assert.equal(edits.editFailure(other), other);
  assert.deepEqual(edits.editFailure({ error: 'Could not resolve to a node', code: 'gh-failed', remote: 'origin' }), {
    error: 'GitHub no longer has it: it may have been deleted meanwhile. Refresh to see the issue as it is now.',
    code: 'not-found',
  });
  assert.deepEqual(edits.editFailure({ error: 'COULD NOT RESOLVE TO A NODE', code: 'gh-failed' }).code, 'not-found');
  assert.deepEqual(edits.editFailure({ error: 'You must have admin rights', code: 'gh-failed', remote: 'origin' }), { error: 'Only a repository admin can delete an issue.', code: 'gh-failed', remote: 'origin' });
  assert.equal(edits.editFailure({ error: 'Not permitted to delete', code: 'gh-failed' }).error, 'Only a repository admin can delete an issue.');
});

test('a folder with no GitHub remote or a failing git is told and nothing is run', async () => {
  const none = setup(() => done, { remoteList: async () => [], configListIncludes: async () => [] });
  assert.equal((await edits.edit(DIR, { kind: 'pin', issueId: 'I_3' })).code, 'no-github-remote');
  assert.deepEqual(none.calls, []);
  setup(() => done, {
    remoteList: async () => {
      throw new Error('not a git repository');
    },
    configListIncludes: async () => [],
  });
  assert.deepEqual(await edits.edit(DIR, { kind: 'pin', issueId: 'I_3' }), { error: 'not a git repository', code: 'git-failed' });
});
