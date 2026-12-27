// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/gitlab/merge-request-edits.ts and merge-request-candidates.ts, and the channels of src/main/ipc/gitlab-mrs.ts:
// every change to a merge request (checked first, then one REST call whose body goes on stdin), what the pickers choose
// from, and the checks of the channels (fake glab).
const srcPaths = require('../testing/paths');
const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { rig, ok, refused } = require('../testing/gitlab-mr-rig');

const edits = require(srcPaths.file('src/main/gitlab/merge-request-edits'));
const candidates = require(srcPaths.file('src/main/gitlab/merge-request-candidates'));
const ipc = require(srcPaths.file('src/main/ipc/gitlab'));

let current = null;
afterEach(() => {
  current?.stop();
  current = null;
});
const setup = (routes, options) => {
  current = rig(routes, options);
  return current;
};
const MR = 'projects/acme%2Fwidgets/merge_requests';
const SHA = 'c'.repeat(40);
const DISC = 'aa11bb22cc33dd44';

/** Every kind: its params, and the method, path and body of the request it makes. */
const CASES = [
  [{ kind: 'comment', iid: 12, body: 'Looks good' }, 'POST', `${MR}/12/notes`, { body: 'Looks good' }, 'Comment added.'],
  [{ kind: 'reply', iid: 12, discussionId: DISC, body: 'Thanks' }, 'POST', `${MR}/12/discussions/${DISC}/notes`, { body: 'Thanks' }, 'Reply added.'],
  [{ kind: 'resolve', iid: 12, discussionId: DISC }, 'PUT', `${MR}/12/discussions/${DISC}`, { resolved: true }, 'Thread resolved.'],
  [{ kind: 'unresolve', iid: 12, discussionId: DISC }, 'PUT', `${MR}/12/discussions/${DISC}`, { resolved: false }, 'Thread reopened.'],
  [{ kind: 'note-edit', iid: 12, noteId: 5, body: 'Fixed' }, 'PUT', `${MR}/12/notes/5`, { body: 'Fixed' }, 'Comment saved.'],
  [{ kind: 'note-delete', iid: 12, noteId: 5, confirmed: true }, 'DELETE', `${MR}/12/notes/5`, null, 'Comment deleted.'],
  [{ kind: 'title', iid: 12, title: '  New title ' }, 'PUT', `${MR}/12`, { title: 'New title' }, 'Title saved.'],
  [{ kind: 'description', iid: 12, description: '' }, 'PUT', `${MR}/12`, { description: '' }, 'Description saved.'],
  [{ kind: 'draft', iid: 12, title: 'Add widgets', draft: true }, 'PUT', `${MR}/12`, { title: 'Draft: Add widgets' }, 'Marked as a draft.'],
  [{ kind: 'draft', iid: 12, title: '[WIP] Add widgets', draft: false }, 'PUT', `${MR}/12`, { title: 'Add widgets' }, 'Marked as ready.'],
  [{ kind: 'close', iid: 12 }, 'PUT', `${MR}/12`, { state_event: 'close' }, 'Merge request closed.'],
  [{ kind: 'reopen', iid: 12 }, 'PUT', `${MR}/12`, { state_event: 'reopen' }, 'Merge request reopened.'],
  [{ kind: 'approve', iid: 12 }, 'POST', `${MR}/12/approve`, {}, 'Approved.'],
  [{ kind: 'approve', iid: 12, sha: SHA }, 'POST', `${MR}/12/approve`, { sha: SHA }, 'Approved.'],
  [{ kind: 'unapprove', iid: 12 }, 'POST', `${MR}/12/unapprove`, {}, 'Approval taken back.'],
  [{ kind: 'merge', iid: 12 }, 'PUT', `${MR}/12/merge`, {}, 'Merged.'],
  [{ kind: 'merge', iid: 12, squash: false, removeSourceBranch: true, sha: SHA, squashMessage: 's', mergeMessage: 'm' }, 'PUT', `${MR}/12/merge`, { squash: false, should_remove_source_branch: true, sha: SHA, squash_commit_message: 's', merge_commit_message: 'm' }, 'Merged.'],
  [{ kind: 'rebase', iid: 12 }, 'PUT', `${MR}/12/rebase`, {}, 'The branch is being rebased.'],
  [{ kind: 'rebase', iid: 12, skipCi: true }, 'PUT', `${MR}/12/rebase`, { skip_ci: true }, 'The branch is being rebased.'],
  [{ kind: 'assignees', iid: 12, userIds: [7, 8] }, 'PUT', `${MR}/12`, { assignee_ids: [7, 8] }, 'Assignees saved.'],
  [{ kind: 'assignees', iid: 12, userIds: [] }, 'PUT', `${MR}/12`, { assignee_ids: [0] }, 'Assignees saved.'],
  [{ kind: 'reviewers', iid: 12, userIds: [8] }, 'PUT', `${MR}/12`, { reviewer_ids: [8] }, 'Reviewers saved.'],
  [{ kind: 'labels', iid: 12, add: ['bug', 'a b'], remove: ['old'] }, 'PUT', `${MR}/12`, { add_labels: 'bug,a b', remove_labels: 'old' }, 'Labels saved.'],
  [{ kind: 'milestone', iid: 12, milestoneId: 4 }, 'PUT', `${MR}/12`, { milestone_id: 4 }, 'Milestone saved.'],
  [{ kind: 'milestone', iid: 12, milestoneId: 0 }, 'PUT', `${MR}/12`, { milestone_id: 0 }, 'Milestone removed.'],
];

test('every kind of change makes its one request, with its text only in the body', async () => {
  for (const [params, method, path, body, message] of CASES) {
    const { calls } = setup([[/./, ok({ id: 1 })]]);
    const answer = await edits.edit('/code/w', { ...params, remote: 'origin' });
    assert.deepEqual([answer.ok, answer.kind, answer.message, answer.result], [true, params.kind, message, null], JSON.stringify(params));
    assert.deepEqual([calls[0].method, calls[0].endpoint, calls[0].input], [method, path, body], JSON.stringify(params));
    assert.deepEqual(calls[0].args.slice(0, 2), ['api', path], 'the path holds numbers and ids only');
    current.stop();
  }
});

test('a merge says whether it is done or waits for the pipeline, and sends the name each GitLab version reads', async () => {
  const { calls } = setup([[/\/merge$/, ({ input }) => (input.sha ? ok({ state: 'merged' }) : ok({ state: 'opened', merge_when_pipeline_succeeds: true }))]]);
  const waits = await edits.edit('/code/w', { kind: 'merge', iid: 12, whenPipelineSucceeds: true });
  assert.equal(waits.message, 'It will be merged when the pipeline succeeds.');
  assert.deepEqual(calls[0].input, { merge_when_pipeline_succeeds: true, auto_merge: true });
  assert.equal((await edits.edit('/code/w', { kind: 'merge', iid: 12, whenPipelineSucceeds: true, sha: SHA })).message, 'Merged.');
});

test("a new merge request takes its branches, its title, the draft mark and the pickers' choices, and gives back its number", async () => {
  const { calls } = setup([[/merge_requests$/, ok({ iid: 33, web_url: 'https://gitlab.com/acme/widgets/-/merge_requests/33' })]]);
  const answer = await edits.edit('/code/w', {
    kind: 'create',
    sourceBranch: 'feat/x',
    targetBranch: 'main',
    title: ' Add x ',
    description: 'why',
    draft: true,
    labels: ['bug'],
    assigneeIds: [7],
    reviewerIds: [8],
    milestoneId: 4,
    removeSourceBranch: true,
    squash: false,
  });
  assert.deepEqual([answer.ok, answer.message, answer.result], [true, 'Merge request created.', { iid: 33, url: 'https://gitlab.com/acme/widgets/-/merge_requests/33' }]);
  assert.deepEqual(calls[0].input, {
    source_branch: 'feat/x',
    target_branch: 'main',
    title: 'Draft: Add x',
    description: 'why',
    labels: 'bug',
    assignee_ids: [7],
    reviewer_ids: [8],
    milestone_id: 4,
    remove_source_branch: true,
    squash: false,
  });
  assert.deepEqual([calls[0].method, calls[0].endpoint], ['POST', MR]);
  await edits.edit('/code/w', { kind: 'create', sourceBranch: 'feat/x', targetBranch: 'main', title: 'Plain' });
  assert.deepEqual(calls[1].input, { source_branch: 'feat/x', target_branch: 'main', title: 'Plain' });
  assert.deepEqual(await edits.edit('/code/w', { kind: 'create', sourceBranch: 'main', targetBranch: 'main', title: 'x' }), { error: 'The source and the target branch must differ.', code: 'bad-request' });
});

test('a change is refused before anything is asked of GitLab when its kind or a field is wrong', async () => {
  const { calls } = setup([[/./, ok({})]]);
  const bad = (params, error) => edits.edit('/code/w', params).then((answer) => assert.deepEqual(answer, { error, code: 'bad-request' }, JSON.stringify(params)));
  await bad([], 'Nothing to change');
  await bad({ kind: 'explode', iid: 1 }, 'Unknown merge request change: explode');
  await bad({ kind: 'comment', iid: 0, body: 'x' }, 'Not a valid iid');
  await bad({ kind: 'comment', iid: 12 }, 'A comment change needs body');
  await bad({ kind: 'comment', iid: 12, body: '   ' }, 'Not a valid body');
  await bad({ kind: 'comment', iid: 12, body: 'x', extra: 1 }, 'A comment change takes no extra');
  await bad({ kind: 'reply', iid: 12, discussionId: '../x', body: 'x' }, 'Not a valid discussionId');
  await bad({ kind: 'note-delete', iid: 12, noteId: 5, confirmed: false }, 'Deleting a comment needs confirming.');
  await bad({ kind: 'title', iid: 12, title: 'two\nlines' }, 'Not a valid title');
  await bad({ kind: 'approve', iid: 12, sha: 'abc' }, 'Not a valid sha');
  await bad({ kind: 'assignees', iid: 12, userIds: ['7'] }, 'Not a valid userIds');
  await bad({ kind: 'labels', iid: 12, add: [], remove: [] }, 'Nothing to change.');
  await bad({ kind: 'labels', iid: 12, add: ['a,b'], remove: [] }, 'Not a valid add');
  await bad({ kind: 'milestone', iid: 12, milestoneId: -1 }, 'Not a valid milestoneId');
  await bad({ kind: 'create', sourceBranch: '-x', targetBranch: 'main', title: 'x' }, 'Not a valid sourceBranch');
  await bad({ kind: 'merge', iid: 12, squash: 'yes' }, 'Not a valid squash');
  assert.equal(calls.length, 0);
  assert.equal(edits.withDraft('(Draft) x', true), 'Draft: x');
  assert.equal(edits.withDraft('draft: x', false), 'x');
});

test('GitLab refusing a change says why in plainer words, and a project that is not there is an error', async () => {
  const cases = [
    [405, 'Method Not Allowed', 'not-allowed', /cannot do that right now/],
    [406, 'Branch cannot be merged', 'conflict', /conflicts/],
    [409, 'SHA does not match HEAD of source branch', 'stale', /New commits/],
  ];
  for (const [status, message, code, words] of cases) {
    setup([[/./, refused(status, message)]]);
    const answer = await edits.edit('/code/w', { kind: 'merge', iid: 12 });
    assert.equal(answer.code, code);
    assert.match(answer.error, words);
    current.stop();
  }
  setup([[/./, refused(403, '403 Forbidden')]]);
  assert.equal((await edits.edit('/code/w', { kind: 'close', iid: 12 })).code, 'forbidden');
  current.stop();
  current = rig([], { remoteUrl: '/local.git' });
  assert.equal((await edits.edit('/code/w', { kind: 'close', iid: 12 })).code, 'no-project');
});

const PICKS = [
  ['labels', /labels\?per_page=50&include_ancestor_groups=true&search=bu%2Fg$/, [{ id: 1, name: 'bug', color: '#ff0000', description: 'd' }], { name: 'bug', color: 'ff0000', description: 'd' }],
  ['users', /members\/all\?per_page=50&query=an$/, [{ id: 7, username: 'ann', name: 'Ann', avatar_url: 'https://x/a.png' }], { id: 7, username: 'ann', name: 'Ann', avatar: 'https://x/a.png' }],
  ['milestones', /milestones\?state=active&per_page=50&include_ancestors=true&search=1$/, [{ id: 4, iid: 1, title: '1.0', state: 'active', due_date: null }, { id: 5 }], { id: 4, iid: 1, title: '1.0', state: 'active', dueDate: null }],
  ['branches', /repository\/branches\?per_page=50&search=ma$/, [{ name: 'main', default: true, protected: true }, { name: 'dev' }], { name: 'main', default: true, protected: true }],
];

test('each picker reads its list of the project, with the search word encoded', async () => {
  const words = { labels: 'bu/g', users: 'an', milestones: '1', branches: 'ma' };
  for (const [kind, pattern, list, first] of PICKS) {
    setup([[pattern, ok(list, { 'X-Next-Page': '2' })]]);
    const answer = await candidates.candidates('/code/w', { kind, query: words[kind] });
    assert.deepEqual([answer.ok, answer.kind, answer.items[0], answer.more, answer.remote], [true, kind, first, true, 'origin'], kind);
    current.stop();
  }
  const { calls } = setup([[/./, ok([])]]);
  const none = await candidates.candidates('/code/w', { kind: 'labels' });
  assert.deepEqual([none.items, none.more, calls[0].endpoint], [[], false, `${MR.replace('/merge_requests', '')}/labels?per_page=50&include_ancestor_groups=true`]);
  setup([[/./, refused(403, '403 Forbidden')]]);
  assert.equal((await candidates.candidates('/code/w', { kind: 'users' })).code, 'forbidden');
});

test('the templates are the .md files of the templates folder, read on the default branch, and one is read as text', async () => {
  setup([
    [/^GET projects\/acme%2Fwidgets$/, ok({ default_branch: 'main' })],
    [
      /repository\/tree\?path=\.gitlab%2Fmerge_request_templates&per_page=100&ref=main$/,
      ok([
        { type: 'blob', name: 'Bug.md', path: '.gitlab/merge_request_templates/Bug.md' },
        { type: 'tree', name: 'sub' },
        { type: 'blob', name: 'notes.txt', path: 'x' },
      ]),
    ],
    [/repository\/files\/\.gitlab%2Fmerge_request_templates%2FBug\.md\?ref=main$/, ok({ content: Buffer.from('## What\n\nwhy', 'utf8').toString('base64'), encoding: 'base64' })],
  ]);
  const list = await candidates.candidates('/code/w', { kind: 'templates' });
  assert.deepEqual([list.ok, list.items, list.ref], [true, [{ name: 'Bug', path: '.gitlab/merge_request_templates/Bug.md' }], 'main']);
  const one = await candidates.candidates('/code/w', { kind: 'template', path: '.gitlab/merge_request_templates/Bug.md', ref: 'main' });
  assert.deepEqual([one.ok, one.text], [true, '## What\n\nwhy']);
  current.stop();
  setup([
    [/^GET projects\/acme%2Fwidgets$/, ok({})],
    [/repository\/tree\?path=\.gitlab%2Fmerge_request_templates&per_page=100$/, refused(404, '404 Tree Not Found')],
  ]);
  assert.deepEqual((await candidates.candidates('/code/w', { kind: 'templates' })).items, []);
  current.stop();
  setup([
    [/^GET projects\/acme%2Fwidgets$/, ok({})],
    [/repository\/tree/, refused(500, '500 Server Error')],
  ]);
  assert.equal((await candidates.candidates('/code/w', { kind: 'templates' })).code, 'glab-failed');
  current.stop();
  setup([
    [/^GET projects\/acme%2Fwidgets$/, refused(403, '403 Forbidden')],
    [/repository\/files/, refused(404, '404 File Not Found')],
  ]);
  assert.equal((await candidates.candidates('/code/w', { kind: 'templates' })).code, 'forbidden');
  assert.equal((await candidates.candidates('/code/w', { kind: 'template', path: '.gitlab/merge_request_templates/x.md', ref: 'main' })).code, 'not-found');
  current.stop();
  setup([[/repository\/files/, ok({})]]);
  assert.equal((await candidates.candidates('/code/w', { kind: 'template', path: '.gitlab/merge_request_templates/x.md', ref: 'main' })).text, '');
});

test("what the pickers may be asked is checked: the kind, the search and the template's path and branch", async () => {
  const { calls } = setup([[/./, ok([])]]);
  const bad = (opts, error) => candidates.candidates('/code/w', opts).then((answer) => assert.deepEqual(answer, { error, code: 'bad-request' }, JSON.stringify(opts)));
  // nosemgrep: ajinabraham.njsscan.generic.hardcoded_secrets.node_secret -- the name of a list that does not exist, not a secret
  await bad({ kind: 'secrets' }, 'Not something to choose from');
  await bad(undefined, 'Not something to choose from');
  await bad({ kind: 'labels', query: 5 }, 'Not a search');
  await bad({ kind: 'labels', query: 'a\nb' }, 'Not a search');
  await bad({ kind: 'labels', query: 'x'.repeat(101) }, 'Not a search');
  for (const path of ['README.md', '.gitlab/merge_request_templates/../../x', 5, '.gitlab/merge_request_templates/' + 'a'.repeat(300)]) {
    await bad({ kind: 'template', path, ref: 'main' }, 'Not a template');
  }
  await bad({ kind: 'template', path: '.gitlab/merge_request_templates/a.md', ref: '-x' }, 'Not a template');
  assert.equal(calls.length, 0);
  current.stop();
  current = rig([], { remoteUrl: '/local.git' });
  assert.equal((await candidates.candidates('/code/w', { kind: 'labels' })).code, 'no-project');
});

function channels() {
  const handlers = new Map();
  const checked = [];
  ipc.register(
    { handle: (channel, listener) => handlers.set(channel, listener) },
    {
      guarded:
        (fn) =>
        async (_event, ...args) =>
          fn(...args),
      guardedEvent:
        (fn) =>
        async (event, ...args) =>
          fn(event, ...args),
    },
    () => ({
      projects: {
        requireGitFolder: (id, folder) => {
          checked.push([id, folder]);
          if (id === 'other') throw new Error('Not a folder of this project');
          return { path: folder || '/code/w' };
        },
      },
    }),
  );
  return { handlers, checked };
}

test('the four channels check the folder first and pass the remote only when it is a plain name', async () => {
  const { calls } = setup([
    [/merge_requests\?/, ok([], { 'X-Total': '0' })],
    [/\/merge_requests\/12$/, ok({ iid: 12 })],
    [/discussions/, ok([])],
    [/approvals/, ok({})],
    [/iids/, ok([])],
    [/labels/, ok([])],
    [/notes$/, ok({ id: 3 })],
    [/^POST graphql/, ok(undefined)],
  ]);
  const { handlers, checked } = channels();
  const list = await handlers.get('get-gitlab-merge-requests')({}, 'p1', '/code/w', { state: 'merged', remote: 'origin' });
  assert.deepEqual([list.ok, list.state], [true, 'merged']);
  assert.equal((await handlers.get('get-gitlab-merge-request')({}, 'p1', '/code/w', { iid: 12 })).head.iid, 12);
  assert.equal((await handlers.get('get-gitlab-merge-request-candidates')({}, 'p1', '/code/w', { kind: 'labels' })).ok, true);
  assert.equal((await handlers.get('edit-gitlab-merge-request')({}, 'p1', '/code/w', { kind: 'comment', iid: 12, body: 'x', remote: '--evil' })).ok, true);
  assert.equal((await handlers.get('get-gitlab-merge-requests')({}, 'p1', '/code/w', null)).ok, true, 'no options is the default list');
  assert.equal((await handlers.get('get-gitlab-merge-requests')({}, 'p1', '/code/w', ['x'])).ok, true);
  assert.equal(checked.length, 6);
  assert.equal(
    calls.some((call) => call.args.includes('--evil')),
    false,
  );
  await assert.rejects(handlers.get('get-gitlab-merge-requests')({}, 'other', '/elsewhere', {}), /Not a folder of this project/);
});
