// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The stateful flows of an open pull request (detail.ts and markdown.ts, inside
// the list of tab.ts) against the goldens captured from the legacy view
// (testing/golden/r10/__goldens__/detail-flow-*.json, written by
// detail-legacy.capture.test.ts before the legacy files were removed; git
// history has it): open on Conversation, Commits, Checks and back; a comment
// typed, previewed and posted; Review changes; Merge confirmed and cancelled;
// Refresh; the repaint held back while a field has the focus; the api errors.
// The page is index.html with its classic scripts but the Pull Requests ones,
// and the Pull Requests island with its names on the test page (testing/page-names) in their place.
// Run: npx vitest run src/renderer/views/pull-requests/detail-flows.golden.test.tsx
/// <reference types="node" />
process.env.TZ = 'UTC';

import '../../../../testing/pull-requests-page-setup';
import { pointFreshPageFrom } from '../../../../testing/pull-requests-page';
import { test, vi } from 'vitest';
import * as React from 'react';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import * as repoTabsModule from '../worktrees/repo-tabs';
import { installGitGraphDialogsIn } from '../git-graph/dialogs/legacy-page';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const golden = require('../../../../testing/golden/index.js');
const { LEXICAL } = require('../../../../testing/golden/render-react.js');
const legacyDir = path.join(import.meta.dirname, '../../legacy');
const GOLDENS = path.join(import.meta.dirname, '../../../../testing/golden/r10/__goldens__');
const skip = !!golden.missingDeps();
const TIMEOUT = 60_000;
const { installRepoTabs } = require('../../../../testing/repo-tabs-vm.js') as { installRepoTabs(context: unknown, tabs: unknown): unknown };

const REPO = '/home/user/demo-shop';
const PROJECT = { id: 'p1', name: 'demo-shop', root: REPO, folders: [{ path: REPO }] };

// The legacy capture's scripts, without the Pull Requests ones (now the islands') nor git-repo-tabs.js (repo-tabs.ts, installed below).
const SCRIPTS = ['session-config.js', 'utils.js', 'purify.min.js'];

/** PICONS, which projects-view.js declared: the typed dictionary of src/renderer/ui/icons.ts as a script of the page (R20a). */
function piconsSource(): string {
  return require('../../../../testing/r20a-islands-classic.js').r20aGlobalsScript(['PICONS']) as string;
}

const NOW = Date.UTC(2026, 0, 10, 12, 0);
// --- What GitHub (through main) answers ---

const iso = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();
const HEAD_OID = 'a'.repeat(40);
const avatar = (n: number) => `https://avatars.example.com/u/${n}?v=4`;

const LIST_PR = {
  id: 'PR_7', number: 7, title: 'Add widgets', state: 'OPEN', isDraft: false, author: 'dev-one', head: 'feature/widgets', base: 'main',
  createdAt: iso(600), additions: 120, deletions: 8, changedFiles: 4, comments: 2, commitCount: 2, checks: 'SUCCESS',
  reviewDecision: 'REVIEW_REQUIRED', mergeable: 'MERGEABLE', mergeStateStatus: 'CLEAN', headOid: HEAD_OID, crossRepository: false,
  url: 'https://github.com/acme/widgets/pull/7', viewerDidAuthor: false, viewerCanUpdate: true, viewerCanClose: true,
};

const REPO_INFO = {
  nameWithOwner: 'acme/widgets', canWrite: true, mergeMethods: ['merge', 'squash', 'rebase'], defaultMethod: 'squash', deleteBranchOnMerge: true,
};

const message = (extra: Record<string, unknown> = {}) => ({
  kind: 'comment', id: 'IC_1', url: 'https://github.com/acme/widgets/pull/7#issuecomment-1', author: 'dev-two', avatar: avatar(2),
  association: 'MEMBER', body: 'Looks **good**', bodyHtml: '<p>Looks <strong>good</strong></p>', createdAt: iso(300), editedAt: null,
  can: { update: false, delete: false, minimize: false, react: true }, minimized: null, reactions: [{ content: 'THUMBS_UP', count: 1, mine: false }], ...extra,
});

const CONVERSATION = {
  ok: true,
  pr: {
    id: 'PR_7', author: 'dev-one', avatar: avatar(1), association: 'OWNER', state: 'OPEN', body: 'Adds widgets.', bodyHtml: '<p>Adds widgets.</p>',
    createdAt: iso(600), comments: 2, commitCount: 2, checks: 'SUCCESS', reviewDecision: 'REVIEW_REQUIRED', mergeable: 'MERGEABLE',
    mergeStateStatus: 'CLEAN', headOid: HEAD_OID, mine: false, pendingReviewId: null,
    can: { update: true, assign: true, label: true, updateBranch: false, close: true, reopen: false },
    reviewers: [{ kind: 'user', login: 'dev-two', avatar: avatar(2), state: 'REQUESTED' }],
    assignees: [{ login: 'dev-one', avatar: avatar(1) }],
    labels: [{ id: 'L_1', name: 'enhancement', color: '84b6eb', description: 'New feature' }],
  },
  timeline: {
    items: [
      { kind: 'commit', oid: '1'.repeat(40), short: '1111111', headline: 'Add the widget', author: 'dev-one', createdAt: iso(500), checks: 'SUCCESS' },
      message(),
      { kind: 'event', type: 'labeled', actor: 'dev-one', createdAt: iso(200), label: { name: 'enhancement', color: '84b6eb' } },
    ],
    hasNextPage: false, endCursor: null,
  },
  threads: [],
};

const COMMITS = {
  ok: true, totalCount: 2, truncated: false,
  commits: [
    { oid: '2'.repeat(40), short: '2222222', headline: 'Fix the widget', author: 'dev-one', avatar: avatar(1), date: iso(100), checks: 'SUCCESS', url: 'https://github.com/acme/widgets/commit/2', body: '' },
    { oid: '1'.repeat(40), short: '1111111', headline: 'Add the widget', author: 'dev-one', avatar: avatar(1), date: iso(500), checks: 'SUCCESS', url: 'https://github.com/acme/widgets/commit/1', body: 'Longer text.' },
  ],
};

const CHECKS = {
  ok: true, headOid: HEAD_OID, rollup: 'FAILURE', summary: { pass: 1, fail: 1, pending: 0, skipped: 0, cancelled: 0 },
  checks: [
    { id: 501, name: 'build', group: 'CI', bucket: 'pass', status: 'COMPLETED', actions: true, runId: 900, title: 'Build', event: 'pull_request', startedAt: iso(30), completedAt: iso(27), required: true, url: 'https://github.com/acme/widgets/actions/runs/900' },
    { id: 502, name: 'test', group: 'CI', bucket: 'fail', status: 'COMPLETED', actions: true, runId: 900, title: 'Test', event: 'pull_request', startedAt: iso(30), completedAt: iso(26), required: false, url: 'https://github.com/acme/widgets/actions/runs/900' },
  ],
};

const THREAD_CONVERSATION = {
  ...CONVERSATION,
  timeline: { ...CONVERSATION.timeline, items: [message({ kind: 'review', id: 'PRR_1', state: 'COMMENTED', body: '', submittedAt: iso(250) })] },
  threads: [{
    id: 'PRRT_1', path: 'src/widget.js', line: 12, resolved: false, outdated: false, resolvedBy: null, reviewId: 'PRR_1',
    can: { resolve: true, unresolve: false, reply: true }, diffHunk: '@@ -1,2 +1,3 @@\n a\n+b',
    comments: [message({ kind: 'review-comment', id: 'PRRC_1', body: 'Rename this', bodyHtml: '<p>Rename this</p>' })],
  }],
};

type Results = Record<string, unknown>;

/** Every answer is a fresh copy: the view changes what it is given (a reaction toggled in place). */
const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value));

/** The window.api answers; `override` replaces some. A merge takes the pull request off the open list. */
function answers(override: Results = {}): Results {
  let items: unknown[] = [LIST_PR];
  return {
    getPullRequests: () => Promise.resolve({ ok: true, repo: REPO_INFO, items, totalCount: items.length, remote: 'origin', remotes: [{ name: 'origin', slug: 'acme/widgets' }] }),
    getPullRequestConversation: () => Promise.resolve(clone(CONVERSATION)),
    getPullRequestCommits: () => Promise.resolve(clone(COMMITS)),
    getPullRequestChecks: () => Promise.resolve(clone(CHECKS)),
    getPullRequestViewed: () => Promise.resolve({ ok: true, viewed: {} }),
    renderPullRequestMarkdown: (_p: string, _r: string, opts: { text?: string }) => Promise.resolve({ ok: true, html: `<p>Rendered: <strong>${String(opts.text)}</strong></p>` }),
    editPullRequest: (_p: string, _r: string, opts: { kind?: string }) => Promise.resolve({ ok: true, message: `Done: ${opts.kind}.` }),
    runPullRequestAction: (_p: string, _r: string, opts: { action?: string }) => {
      if (opts.action === 'merge') items = [];
      return Promise.resolve({ ok: true, message: `Done: ${opts.action}.` });
    },
    ...override,
  };
}


interface View {
  fake: { take(): { method: string; args: unknown[] }[]; setResult(method: string, result: unknown): void };
  errors?: Error[];
  html(selector?: string): string;
  click(selector: string): Promise<unknown>;
  input(selector: string, value: string): Promise<unknown>;
  change(selector: string, value?: string): Promise<unknown>;
  keydown(selector: string, key: string, init?: Record<string, unknown>): Promise<unknown>;
  tick(ms: number): Promise<void>;
  run(fn: (win: Record<string, unknown> & { document: Document }) => unknown): Promise<unknown>;
  unmount(): Promise<void>;
}

async function openView(results: Results, localStorage: Record<string, string> = {}): Promise<View> {
  const env = await golden.loadLegacy({
    page: 'index', scripts: SCRIPTS, results, localStorage, time: NOW,
    globals: {
      selectedProject: () => PROJECT,
      projectTab: () => 'git',
      projectGitView: () => 'pulls',
      // projects-view.js's, the one repo-tabs.ts labels a repository with.
      pathBasename: (p: string) => String(p || '').split(/[\\/]/).filter(Boolean).pop() || '',
      showContextMenu: () => undefined,
    },
    beforeScripts: (e: { window: object; dom: { getInternalVMContext(): vm.Context } }) => {
      installRepoTabs(e.window, repoTabsModule);
      installGitGraphDialogsIn(e.window);
      new vm.Script(piconsSource()).runInContext(e.dom.getInternalVMContext());
    },
  });
  // The env's window becomes the globals (window, document, the fake clock), PICONS read in it.
  const view = await golden.renderReact(<React.Fragment />, { env, lexical: [...LEXICAL, 'PICONS'] });
  // A fresh module each time: the tab keeps its state per project, as a fresh page would not.
  vi.resetModules();
  const { installPullRequestsIsland } = await import('./island');
  installPullRequestsIsland();
  (await import('../../../../testing/page-names/views/pull-requests/island')).installPullRequestsIsland();
  // The fresh modules' page seams follow the env's window.
  await pointFreshPageFrom();
  await view.run((win: Record<string, unknown> & { document: Document }) => {
    const body = win.document.createElement('div');
    body.id = 'git-workspace-view';
    win.document.body.appendChild(body);
    (win.renderProjectPullRequestsTab as (p: unknown, b: Element) => void)(PROJECT, body);
  });
  return view as View;
}

function maybe(view: View, selector: string): string | null {
  try { return view.html(selector); } catch { return null; }
}

/** The detail and what surrounds it: the row, the notice, the dialog on top, the api calls since the last shot. */
function shot(view: View, step: string) {
  return {
    step,
    html: maybe(view, '.pr-detail'),
    rowHtml: maybe(view, '.pr-row'),
    noticeHtml: maybe(view, '#pr-notice'),
    dialogHtml: maybe(view, '.gg-dialog-overlay'),
    // The list itself, when no row is left in it (a merged pull request leaves the open list).
    listHtml: maybe(view, '.pr-row') ? null : maybe(view, '#pr-list'),
    calls: view.fake.take(),
  };
}

type Snap = (label: string, opts?: { callsOnly?: boolean }) => void;

/** Runs a scenario in a fresh window; its steps must equal the legacy golden. */
function scenario(name: string, opts: { override?: Results; localStorage?: Record<string, string> }, drive: (view: View, snap: Snap) => Promise<void>) {
  test(`pull request detail React equals legacy: ${name}`, { skip, timeout: TIMEOUT }, async () => {
    const results = answers(opts.override);
    const view = await openView(results, opts.localStorage);
    const steps: ReturnType<typeof shot>[] = [];
    const snap: Snap = (label, o) => {
      steps.push(o?.callsOnly ? { step: label, calls: view.fake.take() } as unknown as ReturnType<typeof shot> : shot(view, label));
    };
    snap('list loaded');
    try {
      await drive(view, snap);
      if (view.errors?.length) throw view.errors[0];
    } finally {
      await view.unmount();
    }
    golden.matchGolden(`detail-flow-${name}`, { steps }, { dir: GOLDENS });
  });
}

const OPEN = '.pr-row';
const TAB = (key: string) => `.pr-tab[data-tab="${key}"]`;
const COMPOSER = '.pr-editor[data-editor="composer:7"]';
const BOX = `${COMPOSER} textarea`;
const focus = (view: View, selector: string, on = true) => view.run((win) => {
  const el = win.document.querySelector(selector) as HTMLElement;
  if (on) el.focus(); else el.blur();
});

/**
 * A click as a person makes it: the button takes the focus first (the mouse does that in the app).
 * A field that is still focused while its action runs (it is disabled meanwhile) stays focused in jsdom,
 * which a browser does not, so a click without this would hold the repaint back for the wrong reason.
 */
const press = async (view: View, selector: string) => { await focus(view, selector); await view.click(selector); };

scenario('tabs', {}, async (view, snap) => {
  await view.click(OPEN);
  snap('opened (conversation)');
  await view.click(TAB('commits'));
  snap('commits');
  await view.click(TAB('checks'));
  snap('checks');
  await view.click(TAB('conversation'));
  snap('back to conversation');
  await view.click(OPEN);
  snap('closed');
  await view.click(OPEN);
  snap('opened again (conversation kept)');
});

scenario('tab-remembered', { localStorage: { 'pullRequests.detailTab': 'checks' } }, async (view, snap) => {
  await view.click(OPEN);
  snap('opened on the remembered tab (checks)');
  await view.click(TAB('commits'));
  snap('commits');
});

scenario('comment', {}, async (view, snap) => {
  await view.click(OPEN);
  snap('opened');
  await view.input(BOX, 'Thanks <all> & more');
  snap('typed');
  await view.click(`${COMPOSER} [data-mode="preview"]`);
  snap('preview');
  await view.click(`${COMPOSER} [data-mode="write"]`);
  snap('back to write');
  await press(view, `${COMPOSER} [data-editor-act="comment"]`);
  snap('posted');
  await view.tick(300);
  snap('after the repaint timer');
});

scenario('comment-empty', {}, async (view, snap) => {
  await view.click(OPEN);
  await press(view, `${COMPOSER} [data-editor-act="comment"]`);
  snap('posted empty');
  await view.input(BOX, '   ');
  await view.click(`${COMPOSER} [data-mode="preview"]`);
  snap('preview of nothing');
});

scenario('comment-keyboard', {}, async (view, snap) => {
  await view.click(OPEN);
  await view.input(BOX, 'Sent with the keyboard');
  await focus(view, BOX);
  snap('typed and focused');
  await view.keydown(BOX, 'Enter', { metaKey: true });
  // The field stays focused while the post runs: jsdom keeps a disabled field focused, a browser does not,
  // so only the api calls of this step are a golden.
  snap('cmd+enter (calls only)', { callsOnly: true });
});

scenario('comment-error', {
  override: { editPullRequest: () => Promise.resolve({ ok: false, error: 'GitHub said <no>.' }) },
}, async (view, snap) => {
  await view.click(OPEN);
  await view.input(BOX, 'Will fail');
  await press(view, `${COMPOSER} [data-editor-act="comment"]`);
  snap('post refused');
  await view.input(BOX, 'Will fail again');
  snap('typing clears the error');
});

scenario('preview-error', {
  override: { renderPullRequestMarkdown: () => Promise.resolve({ ok: false, error: 'No preview <today>.' }) },
}, async (view, snap) => {
  await view.click(OPEN);
  await view.input(BOX, 'Some text');
  await view.click(`${COMPOSER} [data-mode="preview"]`);
  snap('preview failed');
});

scenario('review-approve', {}, async (view, snap) => {
  await view.click(OPEN);
  snap('opened');
  await view.click('[data-act="review"]');
  snap('review dialog');
  await view.input('#pr-review-body', 'Ship it');
  await view.click('input[name="pr-review-event"][value="APPROVE"]');
  snap('approve chosen');
  await press(view, '.gg-dialog-primary');
  snap('submitted');
  await view.tick(300);
  snap('after the repaint');
});

scenario('review-cancel', {}, async (view, snap) => {
  await view.click(OPEN);
  await view.click('[data-act="review"]');
  await view.click('input[name="pr-review-event"][value="REQUEST_CHANGES"]');
  await view.click('.gg-dialog-cancel');
  snap('cancelled');
});

scenario('review-error', {
  override: { editPullRequest: () => Promise.resolve({ ok: false, error: 'Review refused <x>.' }) },
}, async (view, snap) => {
  await view.click(OPEN);
  await view.click('[data-act="review"]');
  await press(view, '.gg-dialog-primary');
  snap('comment review refused');
});

scenario('review-own', {
  override: { getPullRequestConversation: () => Promise.resolve({ ...clone(CONVERSATION), pr: { ...CONVERSATION.pr, mine: true } }) },
}, async (view, snap) => {
  await view.click(OPEN);
  await view.click('[data-act="review"]');
  snap('review dialog on one\'s own pull request');
});

scenario('review-before-conversation', {
  override: { getPullRequestConversation: () => new Promise(() => undefined) },
}, async (view, snap) => {
  await view.click(OPEN);
  snap('conversation still loading');
  await view.click('[data-act="review"]');
  await press(view, '.gg-dialog-primary');
  snap('review before the conversation is read');
});

scenario('merge-confirm', {}, async (view, snap) => {
  await view.click(OPEN);
  snap('opened');
  await view.click('[data-act="merge"]');
  snap('merge dialog');
  await view.change('#pr-merge-method', 'rebase');
  await press(view, '.gg-dialog-primary');
  snap('confirmed');
  await view.tick(300);
  snap('after the list is read again');
});

scenario('merge-cancel', {}, async (view, snap) => {
  await view.click(OPEN);
  await view.click('[data-act="merge"]');
  snap('merge dialog');
  await view.click('.gg-dialog-cancel');
  snap('cancelled');
  await view.tick(300);
  snap('after');
});

scenario('merge-error', {
  override: { runPullRequestAction: () => Promise.resolve({ ok: false, error: 'Merge blocked <by rules>.' }) },
}, async (view, snap) => {
  await view.click(OPEN);
  await view.click('[data-act="merge"]');
  await press(view, '.gg-dialog-primary');
  snap('merge refused');
  await view.click('.gg-dialog-cancel');
  snap('cancelled after the refusal (list read again)');
});

scenario('close-with-comment', {}, async (view, snap) => {
  await view.click(OPEN);
  await press(view, `${COMPOSER} [data-editor-act="close"]`);
  snap('close without a comment asks first');
  await view.click('.gg-dialog-cancel');
  await view.input(BOX, 'Closing, superseded');
  await press(view, `${COMPOSER} [data-editor-act="close"]`);
  snap('closed with a comment');
});

scenario('refresh', {}, async (view, snap) => {
  await view.click(OPEN);
  await view.click(TAB('commits'));
  snap('commits shown');
  view.fake.setResult('getPullRequestCommits', () => Promise.resolve({
    ...COMMITS, totalCount: 3, commits: [{ ...COMMITS.commits[0], oid: '3'.repeat(40), short: '3333333', headline: 'A newer commit' }, ...COMMITS.commits],
  }));
  await view.click('#pr-refresh');
  snap('refresh clicked');
  await view.tick(300);
  snap('refreshed');
  await view.tick(61_000);
  snap('a minute later');
});

scenario('refresh-error', {}, async (view, snap) => {
  await view.click(OPEN);
  snap('opened');
  view.fake.setResult('getPullRequestConversation', () => Promise.resolve({ ok: false, error: 'GitHub is down <503>.' }));
  await view.click('#pr-refresh');
  await view.tick(300);
  snap('refresh failed: what was shown stays and the notice says why');
});

scenario('typing-holds-repaint', {}, async (view, snap) => {
  await view.click(OPEN);
  await view.input(BOX, 'Half written');
  await focus(view, BOX);
  // A new comment arrives meanwhile: it only shows once the repaint is let through.
  view.fake.setResult('getPullRequestConversation', () => {
    const next = clone(CONVERSATION);
    next.timeline.items.push(message({ id: 'IC_2', author: 'dev-three', body: 'Arrived while typing', bodyHtml: '<p>Arrived while typing</p>' }));
    return Promise.resolve(next);
  });
  await view.click('#pr-refresh');
  await view.tick(300);
  snap('refresh while typing (repaint held back)');
  await focus(view, BOX, false);
  await view.tick(300);
  // The view flushes the held repaint from the list's onfocusout property, which jsdom never calls, so
  // nothing happens here in this harness (and only the calls are a golden); the next repaint shows what was held.
  snap('focus left (calls only)', { callsOnly: true });
  await view.click('#pr-refresh');
  await view.tick(300);
  snap('refreshed again, nothing has the focus: the new comment shows and the draft is put back');
});

scenario('error-conversation', {
  override: { getPullRequestConversation: () => Promise.resolve({ ok: false, error: 'Could not <read> it.' }) },
}, async (view, snap) => {
  await view.click(OPEN);
  snap('conversation failed');
  await view.click(TAB('commits'));
  snap('commits (the conversation also failed)');
  view.fake.setResult('getPullRequestConversation', () => Promise.resolve(clone(CONVERSATION)));
  await view.click(TAB('conversation'));
  await view.click('[data-act="tab-retry"]');
  snap('retried');
});

scenario('error-throws', {
  override: { getPullRequestCommits: () => Promise.reject(new Error('socket hang up')), getPullRequestChecks: () => Promise.resolve(undefined) },
}, async (view, snap) => {
  await view.click(OPEN);
  await view.click(TAB('commits'));
  snap('commits: the call threw');
  await view.click(TAB('checks'));
  snap('checks: no answer');
});

scenario('empty-tabs', {
  override: {
    getPullRequestCommits: () => Promise.resolve({ ok: true, commits: [], totalCount: 0 }),
    getPullRequestChecks: () => Promise.resolve({ ok: true, checks: [], summary: {} }),
  },
}, async (view, snap) => {
  await view.click(OPEN);
  await view.click(TAB('commits'));
  snap('no commits');
  await view.click(TAB('checks'));
  snap('no checks');
});

scenario('commit-open', {}, async (view, snap) => {
  const row = `.pr-commit[data-commit="${'1'.repeat(40)}"] .pr-commit-row`;
  await view.click(OPEN);
  await view.click(TAB('commits'));
  await view.click(row);
  snap('a commit opened');
  await view.click(row);
  snap('the commit closed again');
});

scenario('thread', { override: { getPullRequestConversation: () => Promise.resolve(clone(THREAD_CONVERSATION)) } }, async (view, snap) => {
  const reply = '.pr-editor[data-editor="reply:PRRT_1"]';
  await view.click(OPEN);
  snap('a thread under its review');
  await view.click('[data-act="thread-reply"]');
  snap('reply editor open');
  await view.input(`${reply} textarea`, 'Done');
  await press(view, `${reply} [data-editor-act="reply"]`);
  snap('reply posted');
  await view.tick(300);
  snap('reply posted, after the repaint timer');
  await view.click('[data-act="thread-resolve"]');
  snap('resolve clicked');
  await view.tick(300);
  snap('after the repaint');
});

scenario('reaction', {}, async (view, snap) => {
  await view.click(OPEN);
  await view.click('.pr-reaction[data-react="THUMBS_UP"]');
  snap('reaction added at once');
  await view.tick(300);
  snap('after');
});

scenario('reaction-refused', {
  override: { editPullRequest: () => Promise.resolve({ ok: false, error: 'Reaction refused.' }) },
}, async (view, snap) => {
  await view.click(OPEN);
  await view.click('.pr-reaction[data-react="THUMBS_UP"]');
  snap('reaction taken back after a refusal');
});
