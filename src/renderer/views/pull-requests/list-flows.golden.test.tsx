// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Pull Requests list's stateful flows (tab.ts, with search.ts and the
// detail of detail.ts) against the goldens of the legacy view
// (project-pull-requests-view.js, pull-request-search.js, pull-request-detail-view.js),
// captured before it was deleted: testing/golden/r10/__goldens__/list-flow-*.json
// (git history has the capture, testing/golden/r10/list-legacy.capture.test.ts).
// The page is index.html's scripts without the Pull Requests ones, then the
// island publishes renderProjectPullRequestsTab, as the islands bundle does.
// Same data, same steps, same snapshot: the normalized HTML, the dialog on top,
// the open check menu, the last context menu's items and the window.api calls.
// Run: npx vitest run src/renderer/views/pull-requests/list-flows.golden.test.tsx
/// <reference types="node" />
process.env.TZ = 'UTC';

import '../../../../testing/pull-requests-page-setup';
import { pointFreshPageFrom } from '../../../../testing/pull-requests-page';
import { test, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import * as repoTabsModule from '../worktrees/repo-tabs';
import { installGitGraphDialogsIn } from '../git-graph/dialogs/legacy-page';
import { createRequire } from 'node:module';
import { Fragment, createElement } from 'react';

const require = createRequire(import.meta.url);
// eslint-disable-next-line @typescript-eslint/no-require-imports
const golden = require('../../../../testing/golden/index.js');
const { installRepoTabs } = require('../../../../testing/repo-tabs-vm.js') as { installRepoTabs(context: unknown, tabs: unknown): unknown };
const legacyDir = path.join(import.meta.dirname, '../../legacy');
const GOLDENS = path.join(import.meta.dirname, '../../../../testing/golden/r10/__goldens__');
const skip = !!golden.missingDeps();
const TIMEOUT = 60_000;

const NOW = Date.UTC(2026, 0, 10, 12, 0);
const REPO = '/home/user/demo-shop';
const REPO2 = '/home/user/demo-api';
const PROJECT = { id: 'p1', name: 'demo-shop', root: REPO, folders: [{ path: REPO }] };
const PROJECT2 = { id: 'p2', name: 'demo-shop', root: REPO, folders: [{ path: REPO }, { path: REPO2 }] };

// The detail scripts plus repo-colors and repo-selection, which the repository tabs need for several repositories.
const SCRIPTS = [
  'session-config.js', 'utils.js', 'repo-colors.js', 'repo-selection.js', 'purify.min.js',
];

/** PICONS, which projects-view.js declared: the typed dictionary of src/renderer/ui/icons.ts as a script of the page (R20a). */
function piconsSource(): string {
  return require('../../../../testing/r20a-islands-classic.js').r20aGlobalsScript(['PICONS']) as string;
}

// --- What GitHub (through main) answers ---

const iso = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();
const HEAD_OID = 'a'.repeat(40);

const pr = (number: number, extra: Record<string, unknown> = {}) => ({
  id: `PR_${number}`, number, title: `Change ${number}`, state: 'OPEN', isDraft: false, author: 'dev-one', head: `feature/f${number}`, base: 'main',
  createdAt: iso(600 + number), additions: 10 + number, deletions: number, changedFiles: 2, comments: 0, commitCount: 1, checks: null,
  reviewDecision: null, mergeable: 'MERGEABLE', mergeStateStatus: 'CLEAN', headOid: HEAD_OID, crossRepository: false,
  url: `https://github.com/acme/widgets/pull/${number}`, viewerDidAuthor: false, viewerCanUpdate: true, viewerCanClose: true, updatedAt: iso(60 + number),
  ...extra,
});

const OPEN_ITEMS = [
  pr(7, { title: 'Add widgets', checks: 'SUCCESS', reviewDecision: 'APPROVED', comments: 2 }),
  pr(6, { title: 'Draft: rework the cart', isDraft: true, author: 'dev-two', checks: 'PENDING' }),
  pr(5, { title: 'Fix the totals', mergeable: 'CONFLICTING', reviewDecision: 'CHANGES_REQUESTED', checks: 'FAILURE', author: 'dev-two' }),
];

const PAGE_ITEMS = [
  pr(4, { title: 'Old merged change', state: 'MERGED', mergedAt: iso(2000) }),
  pr(3, { title: 'Closed idea', state: 'CLOSED', closedAt: iso(3000), author: 'dev-three' }),
];

const REPO_INFO = {
  nameWithOwner: 'acme/widgets', url: 'https://github.com/acme/widgets', canWrite: true, mergeMethods: ['merge', 'squash', 'rebase'], defaultMethod: 'squash', deleteBranchOnMerge: true,
};
const REMOTES = [{ name: 'origin', slug: 'acme/widgets' }];

type Results = Record<string, unknown>;
const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value));

const listAnswer = (items: unknown[], extra: Record<string, unknown> = {}) => ({
  ok: true, repo: REPO_INFO, items: clone(items), totalCount: items.length, remote: 'origin', remotes: REMOTES, ...extra,
});

const FILES = {
  ok: true, truncated: false,
  files: [
    { index: 0, path: 'src/widget.js', status: 'modified', insertions: 3, deletions: 1, patch: '@@ -1,2 +1,4 @@\n a\n-b\n+c\n+d\n+e' },
    { index: 1, path: 'src/new/thing.js', status: 'added', insertions: 2, deletions: 0, patch: '@@ -0,0 +1,2 @@\n+x\n+y' },
    { index: 2, path: 'README.md', status: 'renamed', oldPath: 'README.txt', insertions: 0, deletions: 0, patch: '' },
  ],
};

/** The window.api answers; `override` replaces some. */
function answers(override: Results = {}): Results {
  return {
    getPullRequests: () => Promise.resolve(listAnswer(OPEN_ITEMS)),
    getPullRequestsPage: (_p: string, _r: string, opts: { after?: string }) => Promise.resolve(opts.after
      ? { ok: true, items: [clone(pr(2, { title: 'Older closed', state: 'CLOSED', closedAt: iso(4000) }))], totalCount: 3, hasNextPage: false, endCursor: null }
      : { ok: true, items: clone(PAGE_ITEMS), totalCount: 3, hasNextPage: true, endCursor: 'CUR1' }),
    getPullRequestTexts: (_p: string, _r: string, opts: { numbers: number[] }) => Promise.resolve({
      ok: true,
      items: opts.numbers.map(n => ({
        number: n, updatedAt: iso(60 + n), body: n === 5 ? 'This fixes the basket rounding.' : 'Nothing special.',
        comments: n === 7 ? ['The basket looks right now.'] : [], files: n === 6 ? ['db/schema.sql'] : ['src/widget.js'], truncated: false,
      })),
    }),
    getPullRequestFiles: () => Promise.resolve(clone(FILES)),
    getPullRequestViewed: () => Promise.resolve({ ok: true, viewed: {} }),
    getPullRequestFileDiff: () => Promise.resolve({ ok: true, diff: '@@ -1 +1 @@\n-old\n+new' }),
    editPullRequest: (_p: string, _r: string, opts: { kind?: string }) => Promise.resolve({ ok: true, message: `Done: ${opts.kind}.` }),
    runPullRequestAction: (_p: string, _r: string, opts: { action?: string }) => Promise.resolve({ ok: true, message: `Done: ${opts.action}.` }),
    ...override,
  };
}

// --- The legacy view ---

interface View {
  fake: { take(): { method: string; args: unknown[] }[]; setResult(method: string, result: unknown): void };
  errors: Error[];
  html(selector?: string): string;
  click(selector: string): Promise<unknown>;
  input(selector: string, value: string): Promise<unknown>;
  change(selector: string, value?: string): Promise<unknown>;
  keydown(selector: string, key: string, init?: Record<string, unknown>): Promise<unknown>;
  tick(ms: number): Promise<void>;
  run(fn: (win: Record<string, unknown> & { document: Document }) => unknown): Promise<unknown>;
  close(): void;
}

type MenuItem = Record<string, unknown> & { onClick?: () => unknown };

/** The items the last showContextMenu call was given (the row's "…" menu, Prompt, the remotes). */
interface Menus { last: MenuItem[] | null }

async function openView(results: Results, project: typeof PROJECT, localStorage: Record<string, string>, menus: Menus): Promise<View> {
  const legacy = await golden.loadLegacy({
    page: 'index', scripts: SCRIPTS, results, localStorage, time: NOW,
    globals: {
      selectedProject: () => project,
      projectTab: () => 'git',
      projectGitView: () => 'pulls',
      // projects-view.js's, the one git-repo-tabs.js labels a repository with.
      pathBasename: (p: string) => String(p || '').split(/[\\/]/).filter(Boolean).pop() || '',
      showContextMenu: (items: MenuItem[]) => { menus.last = items; },
      openWebPagePanel: () => undefined,
    },
    beforeScripts: (env: { window: object; dom: { getInternalVMContext(): vm.Context } }) => {
      // git-repo-tabs.js is repo-tabs.ts now (the islands bundle publishes it).
      installRepoTabs(env.window, repoTabsModule);
      installGitGraphDialogsIn(env.window);
      new vm.Script(piconsSource()).runInContext(env.dom.getInternalVMContext());
    },
  });
  // The env's globals for the modules (window, document, the fake clock; PICONS by its bare name).
  await golden.renderReact(createElement(Fragment), { env: legacy, lexical: ['PICONS'] });
  // A fresh copy of the modules for each window: the tab's state lives in them, as it lives in the page.
  vi.resetModules();
  const { installPullRequestsIsland } = await import('./island');
  installPullRequestsIsland();
  (await import('../../../../testing/page-names/views/pull-requests/island')).installPullRequestsIsland();
  // The fresh modules' page seams follow the env's window.
  await pointFreshPageFrom();
  await legacy.run((win: Record<string, unknown> & { document: Document }) => {
    const body = win.document.createElement('div');
    body.id = 'git-workspace-view';
    win.document.body.appendChild(body);
    (win.renderProjectPullRequestsTab as (p: unknown, b: Element) => void)(project, body);
  });
  return legacy as View;
}

function maybe(view: View, selector: string): string | null {
  try { return view.html(selector); } catch { return null; }
}

/** A context menu's items as data: labels, heads, separators and states (the handlers are not data). */
function menuData(items: MenuItem[] | null): unknown {
  if (!items) return null;
  return items.map((item) => {
    const out: Record<string, unknown> = {};
    for (const key of ['label', 'head', 'sep', 'separator', 'type', 'disabled', 'danger', 'checked', 'hint']) {
      if (item[key] !== undefined) out[key] = item[key];
    }
    if (typeof item.icon === 'string') out.icon = item.icon;
    return out;
  });
}

type Snap = (label: string) => void;

/** Runs a scenario in a fresh window; its steps are the golden. */
function scenario(
  name: string,
  opts: { override?: Results; localStorage?: Record<string, string>; project?: typeof PROJECT },
  drive: (view: View, snap: Snap, menus: Menus) => Promise<void>,
) {
  test(`pull requests list golden: ${name}`, { skip, timeout: TIMEOUT }, async () => {
    const results = answers(opts.override);
    const menus: Menus = { last: null };
    const view = await openView(results, opts.project || PROJECT, opts.localStorage || {}, menus);
    const steps: unknown[] = [];
    const snap: Snap = (label) => {
      steps.push({
        step: label,
        html: maybe(view, '#git-workspace-view'),
        dialogHtml: maybe(view, '.gg-dialog-overlay'),
        menuHtml: maybe(view, '.pr-filter-menu'),
        contextMenu: menuData(menus.last),
        calls: view.fake.take(),
      });
      menus.last = null;
    };
    await view.tick(0);
    snap('loaded');
    try {
      await drive(view, snap, menus);
      if (view.errors.length) throw view.errors[0];
    } finally {
      await (view as unknown as { unmount(): Promise<void> }).unmount();
    }
    golden.matchGolden(`list-flow-${name}`, { steps }, { dir: GOLDENS });
  });
}

const pick = async (view: View, menus: Menus, label: string) => {
  const item = (menus.last || []).find(i => i.label === label);
  if (!item || typeof item.onClick !== 'function') throw new Error(`no menu item ${label}`);
  item.onClick();
  await view.tick(0);
};

scenario('load', {}, async () => undefined);

scenario('empty', { override: { getPullRequests: () => Promise.resolve(listAnswer([])) } }, async () => undefined);

scenario('gh-missing', {
  override: { getPullRequests: () => Promise.resolve({ ok: false, code: 'gh-missing', error: 'Install the GitHub CLI <gh> to list pull requests.' }) },
}, async (view, snap) => {
  view.fake.setResult('getPullRequests', () => Promise.resolve(listAnswer(OPEN_ITEMS)));
  await view.click('[data-act="retry"]');
  await view.tick(0);
  snap('Try again, gh there now');
});

scenario('gh-auth', {
  override: { getPullRequests: () => Promise.resolve({ ok: false, code: 'gh-auth', error: 'Run gh auth login <first>.' }) },
}, async () => undefined);

scenario('no-remote', {
  override: { getPullRequests: () => Promise.resolve({ ok: false, code: 'no-github-remote', error: 'ignored' }) },
}, async () => undefined);

scenario('error', {
  override: { getPullRequests: () => Promise.resolve({ ok: false, error: 'GitHub said <503>.' }) },
}, async () => undefined);

scenario('error-throws', {
  override: { getPullRequests: () => Promise.reject(new Error('socket hang up')) },
}, async () => undefined);

scenario('refresh', {}, async (view, snap) => {
  view.fake.setResult('getPullRequests', () => Promise.resolve(listAnswer([pr(8, { title: 'A newer change' }), ...OPEN_ITEMS])));
  await view.click('#pr-refresh');
  snap('refresh clicked (busy notice)');
  await view.tick(300);
  snap('refreshed');
  await view.tick(61_000);
  await view.run((win) => { (win as unknown as Window).dispatchEvent(new (win as unknown as { Event: typeof Event }).Event('focus')); });
  await view.tick(0);
  snap('window focused a minute later: read again');
});

scenario('refresh-error', {}, async (view, snap) => {
  view.fake.setResult('getPullRequests', () => Promise.resolve({ ok: false, error: 'GitHub is down <503>.' }));
  await view.click('#pr-refresh');
  await view.tick(300);
  snap('refresh failed: the list stays and the notice says why');
  await view.click('#pr-notice .wt-notice-close');
  snap('notice dismissed');
});

scenario('filters', {}, async (view, snap) => {
  await view.click('#pr-filter');
  snap('filter menu');
  await view.click('.pr-filter-menu input[data-key="closed"]');
  await view.tick(0);
  snap('closed ticked: a first page read');
  await view.click('.pr-filter-menu input[data-key="merged"]');
  await view.tick(0);
  snap('merged ticked too');
  await view.click('#pr-filter');
  snap('menu closed');
  await view.click('[data-act="page-more"]');
  await view.tick(0);
  snap('Load 10 more');
  await view.click('#pr-filter');
  await view.click('.pr-filter-menu [data-act="reset"]');
  await view.tick(0);
  snap('reset to open and draft');
});

scenario('people', {}, async (view, snap) => {
  await view.click('#pr-people');
  snap('people menu');
  await view.click('.pr-filter-menu input[data-login="dev-two"]');
  await view.tick(0);
  snap('dev-two chosen');
  await view.click('.pr-filter-menu [data-act="everyone"]');
  await view.tick(0);
  snap('everyone again');
});

scenario('search', {}, async (view, snap) => {
  await view.input('#pr-search', 'widgets');
  snap('typed (not applied yet)');
  await view.tick(200);
  snap('a title matches');
  await view.input('#pr-search', 'basket');
  await view.tick(200);
  snap('a word in texts: texts asked');
  await view.tick(0);
  snap('texts read: description and comment matches');
  await view.input('#pr-search', '*.sql');
  await view.keydown('#pr-search', 'Enter');
  await view.tick(0);
  snap('a file pattern, applied on Enter');
  await view.input('#pr-search', 'nothing-matches-this');
  await view.tick(200);
  snap('no match');
  await view.keydown('#pr-search', 'Escape');
  await view.tick(0);
  snap('Escape empties it');
});

scenario('search-texts-error', {
  override: { getPullRequestTexts: () => Promise.resolve({ ok: false, error: 'Rate limited <x>.' }) },
}, async (view, snap) => {
  await view.input('#pr-search', 'basket');
  await view.tick(200);
  await view.tick(0);
  snap('texts failed');
  view.fake.setResult('getPullRequestTexts', answers().getPullRequestTexts);
  await view.click('[data-act="texts-retry"]');
  await view.tick(0);
  snap('retried');
});

scenario('prompt', {}, async (view, snap, menus) => {
  await view.click('#pr-prompt');
  snap('prompt menu');
  await view.click('#pr-prompt');
  await pick(view, menus, (menus.last || []).find(i => typeof i.label === 'string')?.label as string);
  snap('first prompt copied');
});

scenario('row-files', { localStorage: { 'pullRequests.detailTab': 'files' } }, async (view, snap) => {
  await view.click('.pr-item[data-pr="7"] .pr-row');
  await view.tick(0);
  snap('opened on its files');
  await view.click('.pr-file[data-file="0"]');
  snap('a diff opened');
  await view.click('[data-act="files-view"][data-view="list"]');
  await view.tick(0);
  snap('as a list');
  await view.click('[data-act="files-expand-all"]');
  await view.tick(0);
  snap('expand all');
  await view.click('[data-act="files-collapse-all"]');
  snap('collapse all');
  await view.click('.pr-item[data-pr="7"] .pr-row');
  snap('closed');
});

scenario('row-menu-close', {}, async (view, snap, menus) => {
  await view.click('.pr-item[data-pr="7"] [data-act="more"]');
  snap('row menu');
  await view.click('.pr-item[data-pr="7"] [data-act="more"]');
  await pick(view, menus, 'Close pull request…');
  snap('close confirmation');
  await view.click('.gg-dialog-primary');
  await view.tick(0);
  snap('closed');
  await view.tick(300);
  snap('list read again');
});

scenario('row-menu-refused', {
  override: { runPullRequestAction: () => Promise.resolve({ ok: false, error: 'Refused <by rules>.' }) },
}, async (view, snap, menus) => {
  await view.click('.pr-item[data-pr="6"] [data-act="more"]');
  snap('row menu of a draft');
  await view.click('.pr-item[data-pr="6"] [data-act="more"]');
  await pick(view, menus, 'Ready for review…');
  await view.click('.gg-dialog-primary');
  await view.tick(0);
  snap('refused: the dialog says why');
  await view.click('.gg-dialog-cancel');
  await view.tick(0);
  snap('cancelled: the list is read again');
});

scenario('title-edit', {}, async (view, snap) => {
  await view.click('.pr-item[data-pr="7"] [data-act="title-edit"]');
  snap('editing');
  await view.input('.pr-item[data-pr="7"] .pr-title-input', '   ');
  await view.click('.pr-item[data-pr="7"] [data-act="title-save"]');
  snap('empty refused');
  await view.input('.pr-item[data-pr="7"] .pr-title-input', 'Add better widgets');
  await view.click('.pr-item[data-pr="7"] [data-act="title-save"]');
  snap('saving');
  await view.tick(0);
  snap('saved');
  await view.click('.pr-item[data-pr="5"] [data-act="title-edit"]');
  await view.keydown('.pr-item[data-pr="5"] .pr-title-input', 'Escape');
  snap('another edit cancelled with Escape');
});

scenario('multi-repo', {
  project: PROJECT2,
  override: {
    getPullRequests: (_p: string, repo: string) => Promise.resolve(repo === REPO2
      ? { ...listAnswer([pr(12, { title: 'API change', url: 'https://github.com/acme/api/pull/12' })]), repo: { ...REPO_INFO, nameWithOwner: 'acme/api' }, remotes: [{ name: 'origin', slug: 'acme/api' }] }
      : listAnswer(OPEN_ITEMS)),
  },
}, async (view, snap) => {
  await view.click('.gg-repo-check[data-index="1"]');
  await view.tick(0);
  snap('second repository added');
  await view.click('#pr-refresh');
  await view.tick(0);
  snap('both refreshed');
  await view.click('.gg-repo-name[data-index="1"]');
  await view.tick(0);
  snap('the second one alone');
});

scenario('remote', {
  override: {
    getPullRequests: (_p: string, _r: string, opts: { remote?: string }) => Promise.resolve({
      ...listAnswer(opts.remote === 'upstream' ? [pr(30, { title: 'Upstream change' })] : OPEN_ITEMS),
      remote: opts.remote || 'origin',
      remotes: [{ name: 'origin', slug: 'dev-one/widgets' }, { name: 'upstream', slug: 'acme/widgets' }],
    }),
  },
}, async (view, snap) => {
  await view.change('#pr-remote', 'upstream');
  snap('upstream chosen: reading');
  await view.tick(0);
  snap('upstream listed');
});
