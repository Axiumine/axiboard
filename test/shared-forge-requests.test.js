// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The words and rules of pull requests and merge requests that the desktop and Axiboard Server share.
const test = require('node:test');
const assert = require('node:assert/strict');
const conflicts = require('../shared/src/pull-conflicts.ts');
const filters = require('../shared/src/gitlab-mr-filter.ts');
const gitlab = require('../shared/src/gitlab-model.ts');
const issues = require('../shared/src/issues-model.ts');
const search = require('../shared/src/pulls-search.ts');

test('the words of a conflict and what was chosen', () => {
  assert.equal(conflicts.noConflictWords('main'), 'Git merges this branch into main with no conflict.');
  assert.equal(conflicts.moreFilesWords(2), 'Conflicting files not shown: 2.');
  assert.deepEqual(
    ['ours', 'theirs', 'both', { text: 'x' }].map((choice) => conflicts.choiceWords(choice, 'main')),
    ['main', 'This branch', 'Both', 'Edited'],
  );
});

test('what each side of a file is as a choice, what a typed text starts from, and what is asked before the push', () => {
  assert.deepEqual(conflicts.sideLabels({ gone: 'ours' }, 'main'), [
    ['ours', 'Delete the file, as main does'],
    ['theirs', 'The file as in this branch'],
  ]);
  assert.deepEqual(conflicts.sideLabels({ gone: 'theirs' }, 'main'), [
    ['ours', 'The file as in main'],
    ['theirs', 'Delete the file, as this branch does'],
  ]);
  assert.equal(conflicts.editOf({ ours: ['a'], theirs: ['b', 'c'] }), 'a\nb\nc');
  assert.equal(conflicts.pushQuestion('main', 'fix'), 'Merge main into fix with these choices and push the commit to fix. Commit hooks do not run.');
});

test('what stands in place of Commit and push', () => {
  const found = { files: [{ path: 'a', resolve: 'blocks' }], more: 0 };
  const idle = { sent: null, pushing: false };
  const unresolved = 'Not every conflict can be resolved here: use an agent.';
  assert.equal(conflicts.standingText(found, idle), null);
  assert.equal(conflicts.standingText(found, { sent: { error: 'x' }, pushing: false }), null);
  assert.equal(conflicts.standingText(found, { sent: null, pushing: true }), 'Committing and pushing…');
  assert.equal(conflicts.standingText(found, { sent: { ok: true, commit: '0123456789', branch: 'fix' }, pushing: false }), 'Pushed 0123456 to fix. Refresh to see the new state of the request.');
  assert.equal(conflicts.standingText({ files: [], more: 0 }, idle), '');
  assert.equal(conflicts.standingText({ files: found.files, more: 1 }, idle), unresolved);
  assert.equal(conflicts.standingText({ files: [{ path: 'a' }], more: 0 }, idle), unresolved);
});

test('the line over a request that shares files with others', () => {
  assert.equal(conflicts.overlapHeadline(1, 'pull request'), '1 open pull request changes the same files');
  assert.equal(conflicts.overlapHeadline(2, 'merge request'), '2 open merge requests change the same files');
});

test('the filters of the merge requests, their options and their words', () => {
  const none = filters.emptyFilters();
  assert.deepEqual(filters.listOptions(none, 1), { state: 'opened', page: 1 });
  const all = { ...none, author: 'ann', assignee: 'None', reviewer: 'bob', labels: ['bug'], milestone: 'v1', draft: 'yes', target: 'main', search: 'x', sort: 'created-asc' };
  assert.deepEqual(filters.listOptions(all, 2), { state: 'opened', page: 2, author: 'ann', assignee: 'None', reviewer: 'bob', labels: ['bug'], milestone: 'v1', draft: 'yes', target: 'main', search: 'x', sort: 'created-asc' });
  assert.equal(filters.anyOn(none), false);
  assert.equal(filters.anyOn(all), true);
  assert.equal(filters.isOn(all, 'sort'), true);
  assert.equal(filters.isOn(none, 'labels'), false);
  assert.deepEqual(filters.cleared(all), { ...none, sort: 'created-asc' });
  assert.equal(filters.filtersText(none), '');
  assert.equal(filters.filtersText(all), 'Search: “x” · Author: ann · Assignee: None · Reviewer: bob · Labels: bug · Milestone: v1 · Target branch: main · Draft: Drafts only · Sort: Oldest');
  assert.equal(filters.filtersText({ ...none, sort: 'odd' }), 'Sort: odd');
});

test('the choices of a filter menu keep the one that is set', () => {
  assert.deepEqual(
    filters.peopleChoices('assignee', 'zed', ['ann']).map((choice) => choice.label),
    ['Any assignee', 'Assigned to nobody', 'zed', 'ann'],
  );
  assert.deepEqual(
    filters.peopleChoices('author', 'ann', ['ann']).map((choice) => choice.label),
    ['Any author', 'ann'],
  );
  assert.deepEqual(
    filters.milestoneChoices('None', ['v1']).map((choice) => choice.value),
    ['', 'None', 'v1'],
  );
  assert.deepEqual(
    filters.targetChoices('', ['main']).map((choice) => choice.value),
    ['', 'main'],
  );
});

const HEAD = { state: 'opened', mergeability: { tone: 'ok', text: 'Ready' }, pipeline: { status: 'success' }, blockingDiscussionsResolved: false, divergedCommits: 2, rebaseInProgress: true, mergeError: 'Boom' };

test('where a merge request stands, line by line', () => {
  const approvals = { approved: false, required: 2, left: 1, approvedBy: [{ username: 'ann' }] };
  assert.deepEqual(gitlab.mrStatusRows(HEAD, approvals), [
    { kind: 'ok', text: 'Ready' },
    { kind: 'ok', text: 'Pipeline passed' },
    { kind: 'ok', text: 'Approved by ann' },
    { kind: 'wait', text: '1 approval left of 2' },
    { kind: 'wait', text: 'Some threads are not resolved' },
    { kind: 'wait', text: 'The target branch is 2 commits ahead' },
    { kind: 'wait', text: 'The branch is being rebased' },
    { kind: 'fail', text: 'Boom' },
  ]);
  const merged = { ...HEAD, state: 'merged', pipeline: { status: 'skipped_by_rule' }, rebaseInProgress: false, mergeError: null };
  assert.deepEqual(gitlab.mrStatusRows(merged, null), [{ kind: 'wait', text: 'Pipeline skipped by rule' }]);
  assert.deepEqual(gitlab.mrStatusRows({ ...merged, pipeline: null }, { approved: true, required: 0, left: 0, approvedBy: [] }), []);
  assert.deepEqual(gitlab.mrStatusRows({ ...HEAD, mergeability: { tone: 'odd', text: 'Odd' }, pipeline: null, blockingDiscussionsResolved: true, divergedCommits: 0, rebaseInProgress: false, mergeError: null }, null), [{ kind: 'wait', text: 'Odd' }]);
  assert.equal(gitlab.mrEndLine({ state: 'merged', mergedBy: { username: 'ann' }, closedBy: null }), 'Merged by ann.');
  assert.equal(gitlab.mrEndLine({ state: 'closed', mergedBy: null, closedBy: null }), 'Closed.');
});

test('a new merge request says what is wrong with it', () => {
  assert.equal(gitlab.titleFromBranch('feat/add-widgets'), 'Add widgets');
  assert.equal(gitlab.titleFromBranch('a/'), '');
  const draft = { source: 'a', target: 'b', title: 't' };
  assert.equal(gitlab.newMrRefusal(draft), null);
  assert.equal(gitlab.newMrRefusal({ ...draft, source: '' }), 'Choose the branch the merge request comes from.');
  assert.equal(gitlab.newMrRefusal({ ...draft, target: '' }), 'Choose the branch it goes into.');
  assert.equal(gitlab.newMrRefusal({ ...draft, target: 'a' }), 'The source and the target branch must differ.');
  assert.equal(gitlab.newMrRefusal({ ...draft, title: ' ' }), 'Give the merge request a title.');
});

test('the prompt of several repositories, the search line and the empty words', () => {
  const repo = { nameWithOwner: 'o/r', url: 'https://Git.Example.com:1/o/r' };
  assert.equal(search.prRepoRef(repo), 'git.example.com:1/o/r');
  const text = search.prGroupedPrompt('numbers', [
    { repo: { nameWithOwner: 'o/a' }, prs: [{ number: 1 }] },
    { repo: undefined, prs: [] },
    { repo: { nameWithOwner: 'o/b' }, prs: [{ number: 2 }] },
  ]);
  assert.match(text, /this pull request in o\/a on GitHub: #1\./);
  assert.match(text, /in o\/b on GitHub: #2\./);
  const counts = { failed: 0, error: '', read: 1, unread: 0, total: 2, matching: 1 };
  assert.equal(search.prSearchStatusText(counts), '1 of 2 pull requests match');
  assert.equal(search.prSearchStatusText({ ...counts, unread: 1 }), 'Searching descriptions, comments and files: 1 of 2 read');
  assert.equal(search.prSearchStatusText({ ...counts, failed: 1, error: 'gh said no' }), '1 pull request could not be searched: gh said no');
  assert.equal(search.prSearchStatusText({ ...counts, failed: 2, total: 1, matching: 1 }), '1 of 1 pull request match');
  assert.equal(search.prSearchStatusText({ ...counts, failed: 2, error: 'no' }), '2 pull requests could not be searched: no');
  assert.equal(search.prNarrowedText('No open pull requests', [], ' '), 'No open pull requests');
  assert.equal(search.prNarrowedText('No open pull requests', ['ann'], 'x'), 'No open pull requests by ann matching “x”');
  assert.equal(search.prNarrowedText('None', ['ann', 'bob', 'cat'], ''), 'None by ann, bob or cat');
});

test('the resolution made from the choices of each file, or none while one is missing', () => {
  const sides = { path: 'a', resolve: 'sides' };
  const blocks = { path: 'b', resolve: 'blocks', blocks: [{}, {}] };
  const drafts = new Map([
    ['a', 'theirs'],
    [conflicts.blockKey('b', 0), 'both'],
    [conflicts.blockKey('b', 1), { text: 'x' }],
  ]);
  assert.deepEqual(conflicts.choicesOf([sides, blocks], drafts), [
    { path: 'a', side: 'theirs' },
    { path: 'b', blocks: ['both', { text: 'x' }] },
  ]);
  assert.equal(conflicts.choicesOf([sides, { path: 'c' }], drafts), null);
  assert.equal(conflicts.choicesOf([sides], new Map([['a', 'both']])), null);
  assert.equal(conflicts.choicesOf([blocks], new Map()), null);
});

test('the prompt of a session that resolves conflicts, and the words of the page', () => {
  const request = { forge: 'gitlab', number: 7, project: 'host group/app', branch: 'fix\nthis', base: 'main', repoPath: '/work/app' };
  assert.equal(conflicts.conflictItem(request), 'group/app!7');
  const prompt = conflicts.conflictPrompt(request, ['a.ts']);
  assert.match(prompt, /GitLab merge request !7 of host\/group\/app \(fix this into main\)/);
  assert.match(prompt, /Files in conflict:\n- a\.ts/);
  assert.doesNotMatch(conflicts.conflictPrompt({ ...request, forge: 'github', project: 'o/r' }, []), /Files in conflict/);
  assert.deepEqual(Object.keys(conflicts.CONFLICT_NOTES), ['binary', 'too-large', 'no-text']);
  assert.equal(conflicts.READING_WORDS, 'Fetching the two branches and merging them…');
  assert.equal(conflicts.CUT_WORDS, 'Not every conflict of this file is shown.');
  assert.equal(conflicts.NOT_HERE_WORDS, 'This conflict cannot be resolved here: use an agent.');
});

test('the choices of the merge request menus, and the words the apps share', () => {
  assert.equal(filters.DEFAULT_SORT, 'created-desc');
  assert.deepEqual(
    filters.SORTS.map(([key]) => key),
    ['created-desc', 'created-asc', 'updated-desc', 'updated-asc'],
  );
  assert.deepEqual(
    filters.DRAFTS.map(([value]) => value),
    ['', 'yes', 'no'],
  );
  assert.deepEqual(
    filters.FILTERS.map(([key]) => key),
    ['author', 'assignee', 'reviewer', 'labels', 'milestone', 'target', 'draft', 'sort'],
  );
  assert.deepEqual(Object.keys(filters.FILTER_CHOICES), ['author', 'assignee', 'reviewer', 'milestone', 'target']);
  assert.deepEqual(gitlab.mrPipelineWords('success'), { kind: 'ok', words: 'passed' });
  assert.deepEqual(gitlab.mrPipelineWords('odd_one'), { kind: 'none', words: 'odd one' });
  assert.equal(issues.GITLAB_LOCKED, "This discussion is locked: only the project's members can comment.");
});

test('the resolution made from the choices: every file, or none', () => {
  const blocks = { path: 'a', resolve: 'blocks', blocks: [{}, {}] };
  const sides = { path: 'b', resolve: 'sides', blocks: [] };
  const drafts = new Map([
    [conflicts.blockKey('a', 0), 'ours'],
    [conflicts.blockKey('a', 1), { text: 'x' }],
    ['b', 'theirs'],
  ]);
  assert.deepEqual(conflicts.choicesOf([blocks, sides], drafts), [
    { path: 'a', blocks: ['ours', { text: 'x' }] },
    { path: 'b', side: 'theirs' },
  ]);
  assert.equal(conflicts.choicesOf([blocks, sides], new Map([['b', 'both']])), null);
  assert.equal(conflicts.choicesOf([{ path: 'c', blocks: [] }], drafts), null);
});

test('the session started to resolve the conflicts is told where, and nothing others wrote but names', () => {
  const request = { forge: 'gitlab', number: 7, project: 'git.example.com group/project', branch: 'fix\nthis', base: 'main', repoPath: '/work/project' };
  assert.equal(conflicts.conflictItem(request), 'group/project!7');
  const prompt = conflicts.conflictPrompt(request, ['a\nb.txt']);
  assert.match(prompt, /^Resolve the merge conflicts of GitLab merge request !7 of git\.example\.com\/group\/project \(fix this into main\)\./);
  assert.match(prompt, /\nFiles in conflict:\n- a b\.txt\n/);
  assert.match(prompt, /glab mr checkout 7 --repo git\.example\.com\/group\/project/);
  assert.doesNotMatch(conflicts.conflictPrompt({ ...request, forge: 'github', project: 'o/a' }, []), /Files in conflict/);
});

test('what is said of a conflict with no lines, a cut one and one that cannot be resolved here', () => {
  assert.deepEqual(Object.keys(conflicts.CONFLICT_NOTES), ['binary', 'too-large', 'no-text']);
  for (const words of [conflicts.READING_WORDS, conflicts.CUT_WORDS, conflicts.NOT_HERE_WORDS]) assert.ok(words.length > 0);
});

test('the sorts, the drafts and the names of the filters, and the marks of a pipeline', () => {
  assert.equal(filters.emptyFilters().sort, filters.DEFAULT_SORT);
  assert.ok(filters.SORTS.length > 0 && filters.DRAFTS.length > 0);
  assert.ok(Object.keys(filters.FILTERS).length > 0);
  assert.deepEqual(gitlab.mrPipelineWords('success'), { kind: 'ok', words: 'passed' });
  assert.deepEqual(gitlab.mrPipelineWords('skipped_by_rule'), { kind: 'none', words: 'skipped by rule' });
  assert.match(issues.GITLAB_LOCKED, /locked/);
});
