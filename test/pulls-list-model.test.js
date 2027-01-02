// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

const {
  ACTION_COPY,
  badges,
  canEdit,
  DEFAULT_FILTER,
  emptyText,
  errorTitle,
  filterLabel,
  isDefaultFilter,
  menuActions,
  mergeBlock,
  METHOD_LABELS,
  mergeLists,
  mergeRepoPullRequests,
  mergeWarnings,
  morePages,
  needsTextDiff,
  PAGE_SIZE,
  PR_FILTERS,
  summaryTextMany,
  noPatchText,
  pagedWords,
  pageStates,
  prStatus,
  prVisible,
  summaryText,
  toggleFilter,
  fileLetter,
  webUrl,
  whenText,
  inAppWebUrl,
  rowMenu,
} = require('../shared/src/pulls-list-model.ts');
const { DEFAULT_FILE_VIEW, FILE_TOOLS } = require('../shared/src/pulls-detail-model.ts');

const { describe, it } = test;

const HEAD = 'c'.repeat(40);

function pr(number, extra = {}) {
  return {
    number,
    title: `Change ${number}`,
    url: '',
    state: 'OPEN',
    isDraft: false,
    createdAt: `2026-03-${String(number).padStart(2, '0')}T09:00:00Z`,
    closedAt: null,
    mergedAt: null,
    author: 'dev-one',
    head: `feature-${number}`,
    headOid: HEAD,
    base: 'main',
    crossRepository: false,
    additions: 4,
    deletions: 2,
    changedFiles: 3,
    mergeable: 'MERGEABLE',
    reviewDecision: null,
    checks: null,
    viewerDidAuthor: false,
    ...extra,
  };
}

const REPO = { nameWithOwner: 'acme/widgets', url: '', permission: 'WRITE', canWrite: true, mergeMethods: ['merge', 'squash'], defaultMethod: 'squash', deleteBranchOnMerge: true };

describe('the list and its filter', () => {
  it('knows open, draft, closed and merged, and shows open and drafts at first', () => {
    assert.equal(prStatus(pr(1)), 'open');
    assert.equal(prStatus(pr(1, { isDraft: true })), 'draft');
    assert.equal(prStatus(pr(1, { state: 'CLOSED' })), 'closed');
    assert.equal(prStatus(pr(1, { state: 'MERGED' })), 'merged');
    assert.deepEqual(DEFAULT_FILTER, ['open', 'draft']);
    assert.deepEqual(pageStates(DEFAULT_FILTER), []);
    assert.deepEqual(pageStates(['merged', 'open', 'closed']), ['CLOSED', 'MERGED']);
  });

  it('makes one list of the open ones and the pages, newest first, as the filter shows them', () => {
    const open = [pr(3), pr(9, { isDraft: true }), pr(1)];
    const page = [pr(7, { state: 'MERGED' }), pr(5, { state: 'CLOSED' }), pr(3)];
    assert.deepEqual(
      mergeLists(open, page, ['open', 'draft', 'closed', 'merged']).map((p) => p.number),
      [9, 7, 5, 3, 1],
    );
    assert.deepEqual(
      mergeLists(open, page, ['open']).map((p) => p.number),
      [3, 1],
    );
    assert.deepEqual(
      mergeLists(open, page, ['merged']).map((p) => p.number),
      [7],
    );
  });

  it('keeps at least one choice, in a fixed order, and says what it shows', () => {
    let filter = [...DEFAULT_FILTER];
    assert.equal(filterLabel(filter), 'Open, Draft');
    assert.equal(isDefaultFilter(filter), true);
    filter = toggleFilter(toggleFilter(filter, 'merged'), 'closed');
    assert.deepEqual(filter, ['open', 'draft', 'closed', 'merged']);
    assert.equal(filterLabel(filter), 'All');
    filter = toggleFilter(toggleFilter(toggleFilter(filter, 'open'), 'draft'), 'closed');
    assert.deepEqual(filter, ['merged']);
    assert.deepEqual(toggleFilter(filter, 'merged'), ['merged']);
    assert.equal(emptyText(['open', 'draft']), 'No open or draft pull requests');
    assert.equal(pagedWords(['CLOSED', 'MERGED']), 'closed and merged');
  });
});

describe('the pull requests of several repositories', () => {
  const day = (n, extra = {}) => pr(n, { createdAt: `2026-03-${String(n).padStart(2, '0')}T09:00:00Z`, ...extra });
  const all = ['open', 'draft', 'closed', 'merged'];
  const keys = (merged) => merged.items.map((e) => `${e.key}#${e.pr.number}`);

  it('is mergeLists for one repository', () => {
    const open = [pr(3), pr(9, { isDraft: true }), pr(1)];
    const page = [pr(7, { state: 'MERGED' }), pr(5, { state: 'CLOSED' }), pr(3)];
    const merged = mergeRepoPullRequests([{ key: 'app', open, pages: page, hasMore: true }], all);
    assert.deepEqual(
      merged.items.map((e) => e.pr.number),
      mergeLists(open, page, all).map((p) => p.number),
    );
    assert.equal(merged.pageShown, 2);
  });

  it('lists every open one of every repository, newest first, ties by repository then number', () => {
    const merged = mergeRepoPullRequests(
      [
        { key: 'app', open: [day(4), day(2)], pages: [], hasMore: false },
        { key: 'lib', open: [day(3), day(2, { number: 12 })], pages: [], hasMore: false },
      ],
      all,
    );
    // lib's #12 is made the same moment as app's #2: the first repository goes first.
    assert.deepEqual(keys(merged), ['app#4', 'lib#3', 'app#2', 'lib#12']);
  });

  it('keeps the same number of two repositories apart', () => {
    const merged = mergeRepoPullRequests(
      [
        { key: 'app', open: [day(5)], pages: [], hasMore: false },
        { key: 'lib', open: [day(5, { title: 'Other' })], pages: [], hasMore: false },
      ],
      all,
    );
    assert.deepEqual(keys(merged), ['app#5', 'lib#5']);
    assert.equal(merged.items[1].pr.title, 'Other');
  });

  it('stops the closed and merged pages where a repository with more pages runs out', () => {
    // The app's page ends at March 6 and GitHub has older ones: the lib's March 4 and 2 could come after one of them.
    const repos = [
      { key: 'app', open: [], pages: [day(8, { state: 'MERGED' }), day(6, { state: 'CLOSED' })], hasMore: true },
      { key: 'lib', open: [], pages: [day(7, { state: 'MERGED' }), day(4, { state: 'MERGED' }), day(2, { state: 'CLOSED' })], hasMore: false },
    ];
    const merged = mergeRepoPullRequests(repos, all);
    assert.deepEqual(keys(merged), ['app#8', 'lib#7', 'app#6']);
    assert.deepEqual(merged.held, { app: 0, lib: 2 });
    assert.equal(merged.pageShown, 3);
    // The next page is asked of the app, the one that stopped it.
    assert.deepEqual(morePages(repos, merged), ['app']);
  });

  it('shows open ones even where a repository has more pages to load', () => {
    const merged = mergeRepoPullRequests(
      [
        { key: 'app', open: [day(9)], pages: [], hasMore: true },
        { key: 'lib', open: [day(8)], pages: [day(3, { state: 'MERGED' })], hasMore: false },
      ],
      all,
    );
    assert.deepEqual(keys(merged), ['app#9', 'lib#8']);
  });

  it('asks every repository with more pages that holds fewer than a page', () => {
    const repos = [
      { key: 'app', open: [], pages: [day(8, { state: 'MERGED' })], hasMore: true },
      { key: 'lib', open: [], pages: [day(7, { state: 'MERGED' })], hasMore: true },
      { key: 'docs', open: [], pages: [], hasMore: false },
    ];
    assert.deepEqual(morePages(repos, mergeRepoPullRequests(repos, all)), ['app', 'lib']);
  });

  it('applies the filter, and an open one hides its number in a page', () => {
    const merged = mergeRepoPullRequests([{ key: 'app', open: [day(3), day(2, { isDraft: true })], pages: [day(3, { state: 'CLOSED' }), day(1, { state: 'CLOSED' })], hasMore: false }], ['open']);
    assert.deepEqual(keys(merged), ['app#3']);
  });

  it('says how many repositories and pull requests there are', () => {
    const listing = (items) => ({ ok: true, repo: REPO, items });
    assert.equal(summaryTextMany([listing([pr(1), pr(2, { isDraft: true })])]), 'acme/widgets · 1 open, 1 draft');
    assert.equal(summaryTextMany([listing([pr(1), pr(2)]), listing([pr(3, { isDraft: true })]), { ok: false }]), '2 repositories · 2 open, 1 draft');
    assert.equal(summaryTextMany([{ ok: false }, undefined]), '');
  });
});

describe('what may be done', () => {
  it('turns Merge off for drafts, conflicts, readers and closed ones, and says why', () => {
    assert.equal(mergeBlock(pr(1), REPO), null);
    assert.match(mergeBlock(pr(1, { isDraft: true }), REPO), /ready for review/);
    assert.match(mergeBlock(pr(1, { mergeable: 'CONFLICTING' }), REPO), /conflicts with main/);
    assert.match(mergeBlock(pr(1), { ...REPO, canWrite: false }), /cannot merge/);
    assert.match(mergeBlock(pr(1), { ...REPO, mergeMethods: [] }), /no merge method/);
    assert.match(mergeBlock(pr(1, { state: 'MERGED' }), REPO), /Only an open/);
  });

  it('offers Convert to draft or Ready for review, then Close, each with its question; Reopen on a closed one', () => {
    assert.deepEqual(menuActions(pr(1)), ['draft', 'close']);
    assert.deepEqual(menuActions(pr(1, { isDraft: true })), ['ready', 'close']);
    assert.deepEqual(menuActions(pr(1, { state: 'CLOSED' })), ['reopen']);
    assert.deepEqual(menuActions(pr(1, { state: 'MERGED' })), []);
    assert.deepEqual(rowMenu(pr(1), { canChangeBase: true }), ['draft', 'base', 'close']);
    assert.deepEqual(rowMenu(pr(1), { canChangeBase: false }), ['draft', 'close']);
    assert.deepEqual(rowMenu(pr(1, { state: 'CLOSED' }), { canChangeBase: true }), ['reopen']);
    assert.equal(ACTION_COPY.reopen.confirm, 'Reopen pull request');
    assert.equal(ACTION_COPY.close.destructive, true);
    assert.match(ACTION_COPY.draft.text, /cannot be merged/);
    assert.equal(canEdit(pr(1), { ...REPO, canWrite: false }), false);
    assert.equal(canEdit(pr(1, { viewerDidAuthor: true }), { ...REPO, canWrite: false }), true);
  });

  it('warns before merging about checks, the review and an unknown mergeability', () => {
    assert.deepEqual(mergeWarnings(pr(1)), []);
    assert.deepEqual(mergeWarnings(pr(1, { checks: 'FAILURE', reviewDecision: 'CHANGES_REQUESTED', mergeable: 'UNKNOWN' })), ['Its checks failed.', 'A reviewer asked for changes.', 'GitHub has not worked out yet whether it can be merged.']);
  });
});

describe('rows', () => {
  it('badges an open pull request, not a merged one', () => {
    assert.deepEqual(
      badges(pr(1, { isDraft: true, mergeable: 'CONFLICTING', reviewDecision: 'APPROVED', checks: 'PENDING' })).map((b) => b.text),
      ['Draft', 'Conflicts', 'Approved', 'Checks running'],
    );
    assert.deepEqual(badges(pr(1, { state: 'MERGED', checks: 'FAILURE' })), []);
  });

  it('opens on GitHub only from a web address', () => {
    assert.equal(webUrl(pr(4, { url: 'https://github.com/acme/widgets/pull/4' })), 'https://github.com/acme/widgets/pull/4');
    assert.equal(webUrl(pr(4)), null);
    assert.equal(webUrl(pr(4, { url: 'javascript:alert(1)' })), null);
  });

  it('shows its page inside the app only over https, as the desktop', () => {
    assert.equal(inAppWebUrl('https://github.com/acme/widgets/pull/4'), 'https://github.com/acme/widgets/pull/4');
    assert.equal(inAppWebUrl('https://git.example.com/acme/widgets/pull/4/files#diff-1'), 'https://git.example.com/acme/widgets/pull/4/files#diff-1');
    for (const url of ['http://github.com/acme/widgets/pull/4', 'javascript:alert(1)', 'file:///etc/hosts', 'https://', 'https:// github.com', '', undefined, 42, `https://github.com/${'a'.repeat(2048)}`]) {
      assert.equal(inAppWebUrl(url), null);
    }
  });

  it('says when it was opened, merged or closed', () => {
    const when = (iso) => `at ${iso?.slice(0, 10)}`;
    assert.equal(whenText(pr(4), when), 'opened at 2026-03-04');
    assert.equal(whenText(pr(4, { state: 'MERGED', mergedAt: '2026-04-01T00:00:00Z' }), when), 'merged at 2026-04-01');
    assert.equal(whenText(pr(4, { state: 'CLOSED', closedAt: '2026-04-02T00:00:00Z' }), when), 'closed at 2026-04-02');
  });

  it('sums up the open ones and names the errors', () => {
    assert.equal(summaryText({ ok: true, repo: REPO, items: [pr(1), pr(2, { isDraft: true })] }), 'acme/widgets · 1 open, 1 draft');
    assert.equal(summaryText({ error: 'x' }), '');
    assert.match(errorTitle('gh-auth'), /Sign in/);
    assert.equal(errorTitle('no-github-remote'), 'No GitHub remote');
    assert.match(errorTitle(undefined), /could not be read/);
  });
});

describe('files', () => {
  const file = (path, lines, extra = {}) => ({
    path,
    oldPath: null,
    status: 'modified',
    insertions: 1,
    deletions: 0,
    patch: lines === null ? null : Array.from({ length: lines }, () => '+x').join('\n'),
    ...extra,
  });

  it('lays them out as a tree at first', () => {
    assert.equal(DEFAULT_FILE_VIEW, 'tree');
    assert.equal(fileLetter(file('a.js', 1)), 'M');
  });

  it('names its four tools for their long press', () => {
    assert.deepEqual(Object.values(FILE_TOOLS), ['Expand all', 'Collapse all', 'View as tree', 'View as list']);
  });

  it('says why a file has no diff', () => {
    assert.match(noPatchText(file('x', null, { tooLarge: true })), /too large/);
    assert.match(noPatchText(file('x', null, { status: 'renamed', insertions: 0, deletions: 0 })), /Renamed/);
    assert.match(noPatchText(file('x', null)), /binary/);
  });
});

describe('the names, the order and the words of the list', () => {
  it('names the four filters in their order and the three ways to merge', () => {
    assert.deepEqual(
      PR_FILTERS.map((f) => `${f.key} ${f.label}`),
      ['open Open', 'draft Draft', 'closed Closed', 'merged Merged'],
    );
    assert.deepEqual(METHOD_LABELS, { merge: 'Create a merge commit', squash: 'Squash and merge', rebase: 'Rebase and merge' });
  });

  it('shows a pull request only when the filter has its status', () => {
    assert.equal(prVisible(pr(1, { isDraft: true }), ['draft']), true);
    assert.equal(prVisible(pr(1, { isDraft: true }), ['open']), false);
  });

  it('asks a repository for more only while it holds fewer than a page of ten', () => {
    assert.equal(PAGE_SIZE, 10);
    const repo = (key, hasMore) => ({ key, open: [], pages: [], hasMore });
    const repos = [repo('app', true), repo('lib', true), repo('docs', false)];
    assert.deepEqual(morePages(repos, { held: { app: PAGE_SIZE, lib: PAGE_SIZE - 1, docs: 0 } }), ['lib']);
  });

  it('puts the undated ones last, and those made together by number', () => {
    const open = [pr(2, { createdAt: null }), pr(1), pr(4, { createdAt: '' }), pr(8, { createdAt: pr(1).createdAt })];
    assert.deepEqual(
      mergeLists(open, [], ['open']).map((p) => p.number),
      [8, 1, 4, 2],
    );
    assert.deepEqual(
      mergeRepoPullRequests([{ key: 'app', open, pages: [], hasMore: false }], ['open']).items.map((e) => e.pr.number),
      [8, 1, 4, 2],
    );
  });

  it("keeps the repositories' order among the undated, their pages after the dated ones", () => {
    const merged = mergeRepoPullRequests(
      [
        { key: 'app', open: [pr(2, { createdAt: null })], pages: [], hasMore: false },
        { key: 'lib', open: [pr(9, { createdAt: null })], pages: [pr(3, { state: 'CLOSED', createdAt: null }), pr(6, { state: 'CLOSED' })], hasMore: false },
      ],
      ['open', 'closed'],
    );
    assert.deepEqual(
      merged.items.map((e) => `${e.key}#${e.pr.number}`),
      ['lib#6', 'app#2', 'lib#9', 'lib#3'],
    );
  });

  it('shows once an open one that is listed twice', () => {
    const merged = mergeRepoPullRequests([{ key: 'app', open: [pr(3), pr(3)], pages: [], hasMore: false }], ['open']);
    assert.equal(merged.items.length, 1);
  });

  it('names one, several or no state where there are none', () => {
    assert.equal(emptyText(['merged']), 'No merged pull requests');
    assert.equal(emptyText(['merged'], ['ann', 'bob']), 'No merged pull requests by ann or bob');
    assert.equal(emptyText(['open'], [], 'login *.sql'), 'No open pull requests matching “login *.sql”');
    assert.equal(emptyText(['draft', 'closed', 'merged']), 'No draft, closed or merged pull requests');
    // The app keeps one choice on: with none there is no state to name.
    assert.equal(emptyText([]), 'No  pull requests');
    assert.equal(pagedWords(['MERGED']), 'merged');
  });
});

describe('what may be done with an unknown repository, checks and review', () => {
  it('lets only the author change it, and nobody merge it', () => {
    assert.equal(canEdit(pr(1), null), false);
    assert.equal(canEdit(pr(1, { viewerDidAuthor: true }), undefined), true);
    assert.equal(canEdit(pr(1), REPO), true);
    assert.match(mergeBlock(pr(1), null), /cannot merge/);
    assert.deepEqual(rowMenu(pr(1, { state: 'MERGED' }), { canChangeBase: true }), []);
  });

  it('warns of each state of the checks and of a missing approval', () => {
    const warnings = (extra) => mergeWarnings(pr(1, extra));
    assert.deepEqual(warnings({ checks: 'ERROR' }), ['Its checks failed.']);
    for (const checks of ['PENDING', 'EXPECTED']) assert.deepEqual(warnings({ checks }), ['Its checks are still running.'], checks);
    assert.deepEqual(warnings({ checks: 'SUCCESS', reviewDecision: 'APPROVED' }), []);
    assert.deepEqual(warnings({ reviewDecision: 'REVIEW_REQUIRED' }), ['It has not been approved yet.']);
  });

  it('badges each state of the checks and a request for changes', () => {
    const shown = (extra) => badges(pr(1, extra)).map((b) => `${b.tone}: ${b.text}`);
    for (const checks of ['FAILURE', 'ERROR']) assert.deepEqual(shown({ checks }), ['bad: Checks failed'], checks);
    for (const checks of ['PENDING', 'EXPECTED']) assert.deepEqual(shown({ checks }), ['warn: Checks running'], checks);
    assert.deepEqual(shown({ checks: 'SUCCESS', reviewDecision: 'CHANGES_REQUESTED' }), ['warn: Changes requested', 'good: Checks passed']);
    assert.deepEqual(shown({ checks: null, reviewDecision: 'REVIEW_REQUIRED' }), []);
  });
});

describe('the words of a listing', () => {
  const listing = (items, extra = {}) => ({ ok: true, repo: REPO, items, ...extra });

  it('says when it was closed for a merged one with no merge date', () => {
    assert.equal(
      whenText(pr(4, { state: 'MERGED', closedAt: '2026-04-03T00:00:00Z' }), (iso) => String(iso)),
      'merged 2026-04-03T00:00:00Z',
    );
  });

  it('names a missing CLI, a missing repository and any other failure', () => {
    assert.equal(errorTitle('gh-missing'), 'The GitHub CLI is needed on the computer');
    assert.equal(errorTitle('not-found'), 'Repository not found on GitHub');
    assert.equal(errorTitle('something-new'), 'The pull requests could not be read');
  });

  it('counts the drafts only when there are some', () => {
    assert.equal(summaryText(listing([pr(1), pr(2)])), 'acme/widgets · 2 open');
    assert.equal(summaryText(listing([pr(1, { isDraft: true }), pr(2, { isDraft: true })])), 'acme/widgets · 0 open, 2 drafts');
    assert.equal(summaryText({ ok: true }), ' · 0 open');
    assert.equal(summaryText(undefined), '');
  });

  it('counts only the repositories that answered', () => {
    assert.equal(summaryTextMany([listing([pr(1)]), undefined]), '1 repository · 1 open');
    assert.equal(summaryTextMany([{ ok: true }, listing([pr(1)])]), '2 repositories · 1 open');
  });
});

describe('a file with no patch', () => {
  const file = (extra = {}) => ({ path: 'a.js', oldPath: null, status: 'modified', insertions: 1, deletions: 0, patch: null, ...extra });
  const renamed = (extra = {}) => file({ status: 'renamed', insertions: 0, ...extra });

  it('has a letter for its status, M for one it does not know', () => {
    assert.deepEqual(
      ['added', 'modified', 'deleted', 'renamed', 'copied'].map((status) => fileLetter({ status })),
      ['A', 'M', 'D', 'R', 'M'],
    );
  });

  it('may have a diff made from its text unless it has a patch, is too large or was only renamed', () => {
    assert.equal(needsTextDiff(file()), true);
    assert.equal(needsTextDiff(renamed({ insertions: 2 })), true);
    assert.equal(needsTextDiff(renamed({ deletions: 2 })), true);
    assert.equal(needsTextDiff(renamed()), false);
    assert.equal(needsTextDiff(file({ patch: '+x' })), false);
    assert.equal(needsTextDiff(file({ tooLarge: true })), false);
  });

  it('says what the computer found when it looked at its text', () => {
    assert.equal(noPatchText(file(), { ok: true, binary: true }), 'A binary file.');
    assert.equal(noPatchText(file(), { ok: true, tooLarge: true }), 'This file is too large to show its diff here.');
    assert.equal(noPatchText(file(), { ok: true, patch: '' }), 'Its text did not change.');
    assert.equal(noPatchText(file(), { ok: false }), 'A binary file, or a diff GitHub does not show.');
    assert.equal(noPatchText(renamed({ deletions: 1 })), 'A binary file, or a diff GitHub does not show.');
  });
});
