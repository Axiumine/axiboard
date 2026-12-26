// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Pull Requests list (project-pull-requests-view.js: the pure helpers, the
// row and its pieces, the footer, the search status, the list of one repository
// and of several) against its rewrite (list-helpers.ts, list.tsx, and the
// builders of tab.ts that render them). The goldens are what the legacy
// builders gave, run in a vm context, captured before the legacy file was
// deleted (git history has that side): testing/golden/r10/__goldens__/list.json.
// The React side is rendered with renderToStaticMarkup, normalized, and must
// equal them; the pure helpers are compared as values. The "builders" side
// runs the same cases through tab.ts's functions of the legacy names, in this
// window with the page's scripts it needs (git-graph-render.js; the repository tabs of repo-tabs.ts).
// Run: npx vitest run src/renderer/views/pull-requests/list.golden.test.tsx
/// <reference types="node" />
process.env.TZ = 'UTC';

import { golden } from '../../../../testing/golden-api';
import '../../../../testing/pull-requests-page-setup';
import { test } from 'vitest';
import path from 'node:path';
import { createRequire } from 'node:module';
import * as gitGraphRender from '../git-graph/render';
import * as Workspace from '../git-workspace/workspace';
import * as Search from './search';
import * as Tab from './tab';
import * as ListHtml from '../../../../testing/pull-requests-list-html';
import * as repoTabsModule from '../worktrees/repo-tabs';
import type { ReactElement, ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Icons } from './commits-checks-helpers';
import {
  PrBadges, PrFooter, PrLinkTools, PrList, PrMultiErrorLine, PrMultiFooter, PrMultiList, PrRepoTag, PrRow, PrSearchStatus, PrTitleEdit,
  type ListDeps, type ListData, type MergedViews, type SearchLike, type ShownView, type WhereLike, type TitleEdit,
} from './list';
import {
  PR_ICONS, plural, prCanEdit, prEmptyText, prFilterLabel, prIsDefaultFilter, prMergeBlock, prMergeLists, prMultiSummaryText,
  prPageStates, prRelative, prRowMenuItems, prStatus, prToggleFilter, prVisible, prWebTitle, prWebUrl, prWhenText, prWordList,
  type MultiEntry, type PrRepo, type PullRequest, type RepoData, type RepoTag, type RowMenuActions,
} from './list-helpers';
import { must } from '../../../../testing/must';
import { partly, unchecked } from '../../../../testing/stand-in';
import { fieldsOf } from '../../../common/unknown-values';

const require = createRequire(import.meta.url);
// git-graph-render.js's functions (render.ts since R12a), run against the page's globals.
const { installGitGraphRender } = unchecked<{ installGitGraphRender(context: unknown, render: unknown): unknown }>(require('../../../../testing/git-graph-render-vm.js'));
const { installRepoTabs } = unchecked<{ installRepoTabs(context: unknown, tabs: unknown): unknown }>(require('../../../../testing/repo-tabs-vm.js'));

const GOLDENS = path.join(import.meta.dirname, '../../../../testing/golden/r10/__goldens__');
const LEGACY = path.join(import.meta.dirname, '../../legacy');
// R23a: a helper the pages no longer load is read from testing/classic.
const { legacyOrClassic } = unchecked<{ legacyOrClassic(dir: string, ...parts: string[]): string }>(createRequire(import.meta.url)('../../../../testing/classic/pages.js'));
const skip = !!golden.missingDeps();
const NOW = new Date('2026-04-01T00:00:00Z');

// ---- The page around the builders: tab.ts reads its globals at call time ----

type Fn = (...args: unknown[]) => unknown;
type Legacy = Record<string, Fn>;

const iconFn = (name: string) => (size: number) => `<svg data-icon="${name}" data-size="${size}"></svg>`;
const ICONS: Icons = new Proxy({}, { get: (_t, name: string) => iconFn(name) });

function loadPage(): Legacy {
  const win = unchecked<Record<string, unknown> & { eval(code: string): unknown }>(window);
  win.RepoSelection = require(legacyOrClassic(LEGACY, 'repo-selection.js'));
  win.RepoColors = require(legacyOrClassic(LEGACY, 'repo-colors.js'));
  win.pathBasename = (p: string) => String(p).split(/[\\/]/).filter(Boolean).pop() || '';
  (fieldsOf(globalThis)).PICONS = ICONS;
  // project-git-view.js's helpers (gitDiffLines, gitTreeRows…) are workspace.ts's, put on the test page here.
  Object.assign(win, { gitDiffLines: Workspace.gitDiffLines, buildGitChangeTree: Workspace.buildGitChangeTree, gitTreeRows: Workspace.gitTreeRows });
  // The repository tabs' helpers (repo-tabs.ts), as the page globals the view calls.
  installRepoTabs(win, repoTabsModule);
  installGitGraphRender(win, gitGraphRender);
  // The *Html builders of the legacy view are the testing helper's: the production components drawn as markup.
  return { ...(unchecked<Legacy>(Search)), ...(unchecked<Legacy>(Tab)), ...(unchecked<Legacy>(ListHtml)) };
}

const L = loadPage();
const call = (name: string, ...args: unknown[]): unknown => (unchecked<Fn>(L[name]))(...args);
const DEPS: ListDeps = {
  icons: ICONS,
  markHtml: (text, search) => String(call('prMarkHtml', text, search)),
  whereText: where => String(call('prSearchWhereText', where)),
};

// ---- Cases ----

type Kind = 'html' | 'json';
interface Case { name: string; kind: Kind; legacy: () => unknown; react: () => unknown }

const cases: Case[] = [];
const html = (name: string, legacy: () => unknown, react: () => ReactElement | null) =>
  cases.push({ name, kind: 'html', legacy, react: () => renderToStaticMarkup(react() ?? <></>) });
const json = (name: string, legacy: () => unknown, react: () => unknown) => cases.push({ name, kind: 'json', legacy, react });

const HEAD = 'c'.repeat(40);
function pr(number: number, extra: Record<string, unknown> = {}): PullRequest {
  return {
    number, title: `Change ${number}`, url: '', state: 'OPEN', isDraft: false,
    createdAt: `2026-03-${String(number).padStart(2, '0')}T09:00:00Z`, closedAt: null, mergedAt: null,
    author: 'dev-one', head: `feature-${number}`, headOid: HEAD, base: 'main', crossRepository: false,
    additions: 4, deletions: 2, changedFiles: 3, mergeable: 'MERGEABLE', reviewDecision: null, checks: null,
    viewerDidAuthor: false, ...extra,
  };
}
const REPO: PrRepo = { nameWithOwner: 'acme/widgets', url: '', permission: 'WRITE', canWrite: true, mergeMethods: ['merge', 'squash'], defaultMethod: 'squash', deleteBranchOnMerge: true };
const URL4 = 'https://github.com/acme/widgets/pull/4';

// -- Pure helpers --

const PRS: Record<string, PullRequest> = {
  open: pr(1), draft: pr(1, { isDraft: true }), closed: pr(1, { state: 'CLOSED' }), merged: pr(1, { state: 'MERGED' }),
  'draft closed': pr(1, { state: 'CLOSED', isDraft: true }), 'no state': { number: 1 }, 'lower case': pr(1, { state: 'merged' }),
};
const FILTERS: (readonly string[] | null | undefined)[] = [
  ['open', 'draft'], ['open'], ['draft'], ['closed'], ['merged'], ['closed', 'merged'], ['merged', 'open', 'closed'],
  ['open', 'draft', 'closed', 'merged'], [], null, undefined, ['nonsense'], ['draft', 'open'], ['open', 'draft', 'open'],
];
const filterName = (f: readonly string[] | null | undefined) => (f == null ? String(f) : `[${f.join(',')}]`);

for (const [name, p] of Object.entries(PRS)) {
  json(`status ${name}`, () => call('prStatus', p), () => prStatus(p));
  for (const f of FILTERS) json(`visible ${name} ${filterName(f)}`, () => call('prVisible', p, f), () => prVisible(p, f));
}
for (const f of FILTERS) {
  json(`page states ${filterName(f)}`, () => call('prPageStates', f), () => prPageStates(f));
  json(`filter label ${filterName(f)}`, () => call('prFilterLabel', f), () => prFilterLabel(f));
  json(`is default filter ${filterName(f)}`, () => call('prIsDefaultFilter', f), () => prIsDefaultFilter(f));
  json(`empty text ${filterName(f)}`, () => call('prEmptyText', f), () => prEmptyText(f));
  json(`empty text people ${filterName(f)}`, () => call('prEmptyText', f, { people: ['ana'], search: '  fix <x>  ' }), () => prEmptyText(f, { people: ['ana'], search: '  fix <x>  ' }));
}
json('empty text people and search', () => call('prEmptyText', ['open', 'draft'], { people: ['ana', 'bob', 'cy'], search: 'login' }), () => prEmptyText(['open', 'draft'], { people: ['ana', 'bob', 'cy'], search: 'login' }));
json('empty text two people', () => call('prEmptyText', ['merged'], { people: ['ana', 'bob'], search: '   ' }), () => prEmptyText(['merged'], { people: ['ana', 'bob'], search: '   ' }));
json('empty text null options', () => call('prEmptyText', ['open'], { people: null, search: null }), () => prEmptyText(['open'], { people: null, search: null }));

const TOGGLES: [string[], string][] = [
  [['open', 'draft'], 'merged'], [['open', 'draft'], 'closed'], [['open', 'draft', 'closed', 'merged'], 'open'], [['merged'], 'merged'],
  [['merged'], 'nonsense'], [['open', 'draft'], 'open'], [['draft'], 'open'], [['merged', 'closed'], 'draft'], [['closed'], 'open'],
];
for (const [f, key] of TOGGLES) json(`toggle ${filterName(f)} ${key}`, () => call('prToggleFilter', f, key), () => prToggleFilter(f, key));

const WORDS = [[], ['a'], ['a', 'b'], ['a', 'b', 'c'], ['one', 'two', 'three', 'four']];
for (const w of WORDS) json(`word list ${w.length}`, () => call('prWordList', w), () => prWordList(w));
for (const n of [0, 1, 2, 11]) json(`plural ${n}`, () => call('prPlural', n, 'file'), () => plural(n, 'file'));

const LISTS: Record<string, [(PullRequest | null)[] | null | undefined, (PullRequest | null)[] | null | undefined, readonly string[] | null | undefined]> = {
  'open and page': [[pr(3), pr(9, { isDraft: true }), pr(1)], [pr(7, { state: 'MERGED' }), pr(5, { state: 'CLOSED' }), pr(3)], ['open', 'draft', 'closed', 'merged']],
  'open only filter': [[pr(3), pr(9, { isDraft: true }), pr(1)], [pr(7, { state: 'MERGED' }), pr(5, { state: 'CLOSED' }), pr(3)], ['open']],
  'merged only filter': [[pr(3), pr(9, { isDraft: true }), pr(1)], [pr(7, { state: 'MERGED' }), pr(5, { state: 'CLOSED' }), pr(3)], ['merged']],
  'nulls and holes': [[null, pr(2)], [pr(2, { title: 'duplicate' }), null], ['open']],
  'null lists': [null, undefined, ['open']],
  'no filter': [[pr(2)], [], null],
  'same date by number': [[pr(2, { createdAt: '2026-03-01T00:00:00Z' }), pr(8, { createdAt: '2026-03-01T00:00:00Z' }), pr(5, { createdAt: '2026-03-01T00:00:00Z' })], [], ['open']],
  'missing dates': [[pr(2, { createdAt: null }), pr(8, { createdAt: undefined }), pr(5)], [], ['open']],
};
for (const [name, [open, page, f]] of Object.entries(LISTS)) {
  json(`merge lists ${name}`, () => (unchecked<PullRequest[]>(call('prMergeLists', open, page, f))).map(p => [p.number, p.title ?? null]), () => prMergeLists(open, page, f).map(p => [p.number, p.title ?? null]));
}

const ISOS: (string | null | undefined)[] = [
  '2026-03-31T23:59:30Z', '2026-03-31T23:00:00Z', '2026-03-31T12:00:00Z', '2026-03-20T00:00:00Z', '2025-12-01T00:00:00Z', '2020-01-01T00:00:00Z',
  '2026-04-02T00:00:00Z', '', null, undefined, 'garbage', '2026-03-31T23:59:00Z',
];
ISOS.forEach((iso, i) => json(`relative ${i}`, () => call('prRelative', iso, NOW), () => prRelative(iso, NOW)));
const WHENS: Record<string, PullRequest> = {
  open: pr(4), draft: pr(4, { isDraft: true }), closed: pr(4, { state: 'CLOSED', closedAt: '2026-03-30T00:00:00Z' }),
  'closed no date': pr(4, { state: 'CLOSED' }), merged: pr(4, { state: 'MERGED', mergedAt: '2026-03-29T00:00:00Z', closedAt: '2026-03-28T00:00:00Z' }),
  'merged closed only': pr(4, { state: 'MERGED', closedAt: '2026-03-28T00:00:00Z' }), 'merged no dates': pr(4, { state: 'MERGED' }),
  'bad created': pr(4, { createdAt: 'nope' }),
};
for (const [name, p] of Object.entries(WHENS)) json(`when ${name}`, () => call('prWhenText', p, NOW), () => prWhenText(p, NOW));

const EDITS: Record<string, [PullRequest, PrRepo | null]> = {
  'repo writer': [pr(1), REPO], 'author only': [pr(1, { viewerDidAuthor: true }), { ...REPO, canWrite: false }], 'neither': [pr(1), { ...REPO, canWrite: false }], 'no repo': [pr(1), null],
  'no repo author': [pr(1, { viewerDidAuthor: true }), null],
};
for (const [name, [p, repo]] of Object.entries(EDITS)) json(`can edit ${name}`, () => call('prCanEdit', p, repo), () => prCanEdit(p, repo));

const BLOCKS: Record<string, [PullRequest, PrRepo | null]> = {
  free: [pr(1), REPO], draft: [pr(1, { isDraft: true }), REPO], closed: [pr(1, { state: 'CLOSED' }), REPO], merged: [pr(1, { state: 'MERGED' }), REPO],
  'no write': [pr(1), { ...REPO, canWrite: false }], 'no repo': [pr(1), null], 'no methods': [pr(1), { ...REPO, mergeMethods: [] }], 'methods missing': [pr(1), { canWrite: true }],
  conflicts: [pr(1, { mergeable: 'CONFLICTING', base: 'release/1.0' }), REPO], 'conflicts draft': [pr(1, { mergeable: 'CONFLICTING', isDraft: true }), REPO], unknown: [pr(1, { mergeable: 'UNKNOWN' }), REPO],
};
for (const [name, [p, repo]] of Object.entries(BLOCKS)) json(`merge block ${name}`, () => call('prMergeBlock', p, repo), () => prMergeBlock(p, repo));

/** What a menu is: its items as plain values, and what each click calls. */
function menuShape(items: unknown): unknown {
  const calls: string[] = [];
  const list = unchecked<{ sep?: boolean; label?: string; icon?: string; disabled?: boolean; danger?: boolean; onClick?: () => void }[]>(items);
  return {
    items: list.map(i => (i.sep ? { sep: true } : { label: i.label, icon: i.icon, disabled: i.disabled, danger: !!i.danger })),
    clicks: list.filter(i => !i.sep).map(i => { i.onClick?.(); return calls.length; }),
    calls,
  };
}
const NAMES = ['reopen', 'ready', 'draft', 'base', 'close'] as const;
function recorded(): { actions: RowMenuActions; seen: string[] } {
  const seen: string[] = [];
  const actions: RowMenuActions = {};
  for (const n of NAMES) actions[n] = () => { seen.push(n); };
  return { actions, seen };
}
const MENUS: Record<string, [PullRequest, PrRepo | null]> = {
  open: [pr(1), REPO], draft: [pr(1, { isDraft: true }), REPO], closed: [pr(1, { state: 'CLOSED' }), REPO], merged: [pr(1, { state: 'MERGED' }), REPO],
  'closed reader': [pr(1, { state: 'CLOSED' }), { ...REPO, canWrite: false }], 'closed reader can reopen': [pr(1, { state: 'CLOSED', viewerCanReopen: true }), { ...REPO, canWrite: false }],
  'open reader': [pr(1), { ...REPO, canWrite: false }], 'open author': [pr(1, { viewerDidAuthor: true }), { ...REPO, canWrite: false }], 'no repo': [pr(1), null],
};
for (const [name, [p, repo]] of Object.entries(MENUS)) {
  const run = (build: (a: RowMenuActions) => unknown) => {
    const { actions, seen } = recorded();
    const items = build(actions);
    const shape = unchecked<{ calls: string[] }>(menuShape(items));
    shape.calls.push(...seen);
    return shape;
  };
  json(`row menu ${name}`, () => run(a => call('prRowMenuItems', p, repo, a)), () => run(a => prRowMenuItems(p, repo, ICONS, a)));
  json(`row menu no actions ${name}`, () => menuShape(call('prRowMenuItems', p, repo)), () => menuShape(prRowMenuItems(p, repo, ICONS)));
}

const WEBS: unknown[] = [
  { url: URL4 }, { url: 'http://git.example/a' }, { url: 'HTTPS://UP.example/x' }, { url: 'javascript:alert(1)' }, { url: 'ftp://x' }, { url: '' }, { url: null }, {}, null, undefined, { url: 4 },
];
WEBS.forEach((p, i) => json(`web url ${i}`, () => call('prWebUrl', p), () => prWebUrl(unchecked<PullRequest>(p))));
const TITLES: PullRequest[] = [pr(4), pr(4, { title: '' }), pr(4, { title: undefined }), pr(4, { title: '  padded  ' }), pr(12, { title: 'A <b>&"' })];
TITLES.forEach((p, i) => json(`web title ${i}`, () => call('prWebTitle', p), () => prWebTitle(p)));

json('state icons', () => ['open', 'draft', 'closed', 'merged', 'filter', 'people', 'prompt'].map(k => Tab.PR_ICONS[unchecked<'open'>(k)](13)),
  () => (['open', 'draft', 'closed', 'merged', 'filter', 'people', 'prompt'] as const).map(k => PR_ICONS[k](13)));
json('state icon default size', () => Tab.PR_ICONS.open(), () => PR_ICONS.open());

// -- Badges, link tools, title edit, repo tag --

const BADGES: Record<string, PullRequest> = {
  none: pr(1), draft: pr(1, { isDraft: true }),
  all: pr(1, { mergeable: 'CONFLICTING', reviewDecision: 'APPROVED', checks: 'SUCCESS' }),
  'conflict approved fail': pr(1, { mergeable: 'CONFLICTING', reviewDecision: 'APPROVED', checks: 'FAILURE' }),
  changes: pr(1, { reviewDecision: 'CHANGES_REQUESTED', checks: 'ERROR' }),
  pending: pr(1, { checks: 'PENDING' }), expected: pr(1, { checks: 'EXPECTED', isDraft: true }),
  'review required': pr(1, { reviewDecision: 'REVIEW_REQUIRED', checks: 'NEUTRAL' }),
  'merged hides': pr(1, { state: 'MERGED', checks: 'FAILURE', mergeable: 'CONFLICTING', reviewDecision: 'APPROVED' }),
  'closed hides': pr(1, { state: 'CLOSED', checks: 'SUCCESS' }),
};
for (const [name, p] of Object.entries(BADGES)) html(`badges ${name}`, () => call('prBadgesHtml', p), () => <PrBadges pr={p} />);

const LINKS: Record<string, PullRequest> = {
  https: pr(4, { url: URL4 }), http: pr(4, { url: 'http://git.example.com/acme/widgets/pull/4' }), none: pr(4), javascript: pr(4, { url: 'javascript:alert(1)' }),
  quotes: pr(4, { url: 'https://github.com/a/b/pull/4?x="1"&y=<2>' }), 'big number': pr(123456, { url: URL4 }), 'upper scheme': pr(4, { url: 'HTTPS://github.com/a/b/pull/4' }),
};
for (const [name, p] of Object.entries(LINKS)) html(`link tools ${name}`, () => call('prLinkToolsHtml', p), () => <PrLinkTools pr={p} icons={ICONS} />);

const EDITS_TITLE: Record<string, TitleEdit> = {
  plain: { text: 'New title', busy: false, error: '' }, busy: { text: 'New title', busy: true, error: '' }, error: { text: 'x', busy: false, error: 'HTTP 422 <bad> & "worse"' },
  'busy and error': { text: 'x', busy: true, error: 'late' }, quotes: { text: 'He said "hi" & \'bye\' <b>', busy: false, error: '' },
  empty: { text: '', busy: false, error: '' }, 'no flags': { text: 'only text' },
};
for (const [name, edit] of Object.entries(EDITS_TITLE)) html(`title edit ${name}`, () => call('prTitleEditHtml', pr(7), edit), () => <PrTitleEdit pr={pr(7)} edit={edit} icons={ICONS} />);

const TAGS: Record<string, RepoTag> = {
  null: null, undefined: undefined, 'no name': { name: '', color: '#fff' }, full: { name: 'api', color: '#d95926', title: '/code/api' }, 'no title': { name: 'web', color: '#00ff00' },
  'no color': { name: 'docs', title: '/code/docs' }, 'name only': { name: 'solo' }, escaping: { name: '<b>x</b> & "y"', color: 'red"; x:"', title: 'a"b<c>&\'d' },
};
for (const [name, tag] of Object.entries(TAGS)) html(`repo tag ${name}`, () => call('prRepoTagHtml', tag), () => <PrRepoTag tag={tag} />);

// -- Rows --

const SEARCH = unchecked<SearchLike>(call('prParseSearch', 'change #3 login'));
const SEARCH_EMPTY = unchecked<SearchLike>(call('prParseSearch', ''));
const WHERE: Record<string, WhereLike> = {
  full: partly<WhereLike>({ title: true, body: true, comments: 2, files: ['a.sql', 'b.sql'] }),
  'one comment': partly<WhereLike>({ title: false, body: false, comments: 1, files: [] }),
  'title only': partly<WhereLike>({ title: true, body: false, comments: 0, files: [] }),
  'many files': partly<WhereLike>({ title: false, body: false, comments: 0, files: Array.from({ length: 14 }, (_, i) => `src/f${i}.sql`) }),
  'twelve files': partly<WhereLike>({ title: false, body: true, comments: 0, files: Array.from({ length: 12 }, (_, i) => `f${i}"<>&.sql`) }),
};
interface RowOpts { expanded?: boolean; repo?: PrRepo | null; now?: Date; titleEdit?: TitleEdit | null; search?: SearchLike | null; where?: WhereLike | null; repoTag?: RepoTag; repoIndex?: number | null }
const ROWS: Record<string, [PullRequest, RowOpts]> = {
  'open default': [pr(4), { repo: REPO }],
  'open no repo': [pr(4), {}],
  'open collapsed no options': [pr(4), {}],
  'open expanded': [pr(4), { repo: REPO, expanded: true }],
  draft: [pr(4, { isDraft: true }), { repo: REPO, expanded: true }],
  'draft badges': [pr(4, { isDraft: true, mergeable: 'CONFLICTING', checks: 'PENDING' }), { repo: REPO }],
  closed: [pr(4, { state: 'CLOSED', closedAt: '2026-03-30T00:00:00Z' }), { repo: REPO }],
  'closed reader': [pr(4, { state: 'CLOSED', closedAt: '2026-03-30T00:00:00Z' }), { repo: { ...REPO, canWrite: false } }],
  merged: [pr(4, { state: 'MERGED', mergedAt: '2026-03-30T00:00:00Z' }), { repo: REPO }],
  'with url https': [pr(4, { url: URL4 }), { repo: REPO }],
  'with url http': [pr(4, { url: 'http://git.example.com/p/4' }), { repo: REPO }],
  'closed with url': [pr(4, { url: URL4, state: 'CLOSED' }), { repo: REPO }],
  'merged with url': [pr(4, { url: URL4, state: 'MERGED' }), { repo: REPO }],
  'can update title': [pr(4, { viewerCanUpdate: true }), { repo: REPO }],
  'title edit': [pr(4, { viewerCanUpdate: true }), { repo: REPO, titleEdit: { text: 'Draft title', busy: false, error: '' } }],
  'title edit busy': [pr(4), { repo: REPO, titleEdit: { text: 'x', busy: true, error: 'oops' } }],
  'no merge method': [pr(4), { repo: { ...REPO, mergeMethods: [] } }],
  conflicts: [pr(4, { mergeable: 'CONFLICTING' }), { repo: REPO }],
  'reader open': [pr(4), { repo: { ...REPO, canWrite: false } }],
  'escaping': [pr(4, { title: '<script>alert("x")</script> & \'q\'', author: '<b>me</b> "x"', head: 'feat/<x>&"y"', base: 'main"z', url: 'https://x.example/?a="1"&b=<2>' }), { repo: REPO }],
  'no counts': [pr(4, { additions: undefined, deletions: undefined, changedFiles: undefined }), { repo: REPO }],
  'zero counts': [pr(4, { additions: 0, deletions: 0, changedFiles: 0 }), { repo: REPO }],
  'one file': [pr(4, { changedFiles: 1 }), { repo: REPO }],
  'big counts': [pr(4, { additions: 12345, deletions: 6789, changedFiles: 250 }), { repo: REPO }],
  'bad date': [pr(4, { createdAt: 'garbage' }), { repo: REPO }],
  'no date': [pr(4, { createdAt: null }), { repo: REPO }],
  'repo tag and index': [pr(3), { repo: REPO, repoTag: { name: 'api', color: '#d95926', title: '/code/api' }, repoIndex: 1 }],
  'repo index zero': [pr(3), { repo: REPO, repoTag: { name: 'api' }, repoIndex: 0 }],
  'tag without index': [pr(3), { repo: REPO, repoTag: { name: 'api', color: '#fff' } }],
  'search title': [pr(3), { repo: REPO, search: SEARCH }],
  'search with where': [pr(3), { repo: REPO, search: SEARCH, where: WHERE.full }],
  'search where one comment': [pr(3), { repo: REPO, search: SEARCH, where: WHERE['one comment'] }],
  'search where title only': [pr(3), { repo: REPO, search: SEARCH, where: WHERE['title only'] }],
  'search where many files': [pr(3), { repo: REPO, search: SEARCH, where: WHERE['many files'] }],
  'search where twelve files': [pr(3), { repo: REPO, search: SEARCH, where: WHERE['twelve files'] }],
  'search escaping title': [pr(3, { title: 'Change <3> & "login"' }), { repo: REPO, search: SEARCH }],
  'search empty terms': [pr(3), { repo: REPO, search: SEARCH_EMPTY, where: WHERE.full }],
  'where without search': [pr(3), { repo: REPO, where: WHERE.full }],
  'search with edit': [pr(3), { repo: REPO, search: SEARCH, titleEdit: { text: 'edit', busy: false, error: '' }, where: WHERE.full }],
  'search with pencil': [pr(3, { viewerCanUpdate: true }), { repo: REPO, search: SEARCH }],
};
for (const [name, [p, o]] of Object.entries(ROWS)) {
  html(`row ${name}`, () => call('prRowHtml', p, { now: NOW, ...o }), () => <PrRow pr={p} deps={DEPS} now={NOW} {...o} />);
}

// -- Lists --

type Data = ListData & Record<string, unknown>;
function repoData(patch: Record<string, unknown> = {}, page: Record<string, unknown> = {}): Data {
  const data = unchecked<Data>(call('prRepoData'));
  Object.assign(data, patch);
  Object.assign(data.page, page);
  return data;
}
const open = (items: PullRequest[], extra: Record<string, unknown> = {}) => ({ repo: REPO, items, totalCount: items.length, truncated: false, ...extra });
const TEXTS = (map: Record<number, unknown>, failed: number[] = [], error: string | null = null) =>
  ({ map: new Map(Object.entries(map).map(([k, v]) => [Number(k), v])), pending: new Set<number>(), failed: new Set(failed), running: 0, error });

interface ListCase { data: () => Data; filter: string[]; view?: (data: Data) => ShownView | null }
const viewOf = (state: Record<string, unknown>) => (data: Data) => unchecked<ShownView>(call('prShownView', data, state));

const LIST_CASES: Record<string, ListCase> = {
  'open and draft': { data: () => repoData({ open: open([pr(2), pr(1, { isDraft: true })]) }), filter: ['open', 'draft'] },
  'open expanded': { data: () => { const d = repoData({ open: open([pr(2), pr(1)]) }); (unchecked<Set<number>>(d.expanded)).add(1); return d; }, filter: ['open'] },
  'draft only filter': { data: () => repoData({ open: open([pr(2), pr(1, { isDraft: true })]) }), filter: ['draft'] },
  'merged reading': { data: () => repoData({ open: open([pr(2), pr(1)]) }), filter: ['merged'] },
  'open and merged page more': { data: () => repoData({ open: open([pr(2)]) }, { key: 'MERGED', loaded: true, items: [pr(5, { state: 'MERGED' })], totalCount: 23, hasNextPage: true, endCursor: 'c1' }), filter: ['open', 'merged'] },
  'page loading': { data: () => repoData({ open: open([]) }, { key: 'MERGED', loaded: true, items: [pr(5, { state: 'MERGED' })], totalCount: 23, hasNextPage: true, loading: true }), filter: ['merged'] },
  'page done': { data: () => repoData({ open: open([]) }, { key: 'MERGED', loaded: true, items: [pr(5, { state: 'MERGED' })], totalCount: 1, hasNextPage: false }), filter: ['merged'] },
  'page done empty': { data: () => repoData({ open: open([]) }, { key: 'MERGED', loaded: true, items: [], totalCount: 0, hasNextPage: false }), filter: ['merged'] },
  'page error': { data: () => repoData({ open: open([pr(2)]) }, { key: 'CLOSED', error: 'HTTP 502 <bad> & "worse"' }), filter: ['open', 'closed'] },
  'closed and merged': { data: () => repoData({ open: open([pr(2)]) }, { key: 'CLOSED', loaded: true, items: [pr(7, { state: 'MERGED' }), pr(5, { state: 'CLOSED' })], totalCount: 2, hasNextPage: false }), filter: ['open', 'closed', 'merged'] },
  'empty open': { data: () => repoData({ open: open([]) }), filter: ['open', 'draft'] },
  'empty all': { data: () => repoData({ open: open([]) }, { loaded: true, key: 'x' }), filter: ['open', 'closed', 'merged'] },
  truncated: { data: () => repoData({ open: open([pr(2)], { truncated: true }) }), filter: ['open'] },
  'truncated and empty': { data: () => repoData({ open: open([], { truncated: true }) }), filter: ['open'] },
  'title edit': { data: () => repoData({ open: open([pr(2), pr(1)]), titleEdit: { number: 2, busy: false, error: '' }, drafts: new Map([['title:2', 'My draft "title"']]) }), filter: ['open'] },
  'title edit other': { data: () => repoData({ open: open([pr(2), pr(1)]), titleEdit: { number: 9, busy: true, error: 'x' } }), filter: ['open'] },
  'title edit busy no draft': { data: () => repoData({ open: open([pr(2, { title: 'Orig <t>' })]), titleEdit: { number: 2, busy: true, error: 'late' } }), filter: ['open'] },
  'reader repo': { data: () => repoData({ open: open([pr(2)], { repo: { ...REPO, canWrite: false } }) }), filter: ['open'] },
  'no repo': { data: () => repoData({ open: { items: [pr(2)] } }), filter: ['open'] },
  'with url rows': { data: () => repoData({ open: open([pr(2, { url: URL4 }), pr(1, { url: 'http://h.example/1' })]) }), filter: ['open'] },
  // With a view: People and the search.
  'people view': { data: () => repoData({ open: open([pr(3, { author: 'bob' }), pr(2, { author: 'alice' })]) }), filter: ['open'], view: viewOf({ filter: ['open'], people: ['bob'], search: '' }) },
  'people empty': { data: () => repoData({ open: open([pr(3, { author: 'bob' })]) }), filter: ['open'], view: viewOf({ filter: ['open'], people: ['zed', 'amy'], search: '' }) },
  'search unread': { data: () => repoData({ open: open([pr(3, { title: 'Add login' }), pr(2, { title: 'Fix login' }), pr(4, { title: 'Docs' })]) }), filter: ['open'], view: viewOf({ filter: ['open'], people: [], search: 'login' }) },
  'search read some': { data: () => repoData({ open: open([pr(3, { title: 'Add login' }), pr(2, { title: 'Docs' })]), texts: TEXTS({ 3: { body: 'x', comments: [], files: [] }, 2: { body: 'about login', comments: ['login!'], files: ['a.sql', 'login.sql'] } }) }), filter: ['open'], view: viewOf({ filter: ['open'], people: [], search: 'login' }) },
  'search matched': { data: () => repoData({ open: open([pr(3, { title: 'Add login' }), pr(2, { title: 'Docs' })]), texts: TEXTS({ 3: { body: '', comments: [], files: [] }, 2: { body: 'about login', comments: ['login!', 'and login'], files: ['*.sql', 'login.sql'] } }) }), filter: ['open'], view: viewOf({ filter: ['open'], people: [], search: 'login' }) },
  'search no match': { data: () => repoData({ open: open([pr(3, { title: 'Add' })]), texts: TEXTS({ 3: { body: '', comments: [], files: [] } }) }), filter: ['open'], view: viewOf({ filter: ['open'], people: [], search: '"no such <thing>"' }) },
  'search failed with error': { data: () => repoData({ open: open([pr(3, { title: 'Add' }), pr(2, { title: 'Two' })]), texts: TEXTS({}, [3, 2], 'rate <limited> & "slow"') }), filter: ['open'], view: viewOf({ filter: ['open'], people: [], search: 'login' }) },
  'search failed no error': { data: () => repoData({ open: open([pr(3, { title: 'Add' })]), texts: TEXTS({}, [3], null) }), filter: ['open'], view: viewOf({ filter: ['open'], people: [], search: 'login' }) },
  'search failed one': { data: () => repoData({ open: open([pr(3, { title: 'Add' })]), texts: TEXTS({}, [3], 'oops') }), filter: ['open'], view: viewOf({ filter: ['open'], people: [], search: 'login' }) },
  'search merged paged narrowed': { data: () => repoData({ open: open([pr(3, { title: 'Add login' })]), texts: TEXTS({ 3: { body: '', comments: [], files: [] } }) }, { key: 'MERGED', loaded: true, items: [pr(5, { state: 'MERGED', title: 'login again' })], totalCount: 230, hasNextPage: true }), filter: ['open', 'merged'], view: viewOf({ filter: ['open', 'merged'], people: [], search: 'login' }) },
  'narrowed people paged': { data: () => repoData({ open: open([pr(3, { author: 'bob' })]) }, { key: 'MERGED', loaded: true, items: [pr(5, { state: 'MERGED', author: 'bob' })], totalCount: 40, hasNextPage: true }), filter: ['open', 'merged'], view: viewOf({ filter: ['open', 'merged'], people: ['bob'], search: '' }) },
  'search waiting for page': { data: () => repoData({ open: open([]) }), filter: ['merged'], view: viewOf({ filter: ['merged'], people: ['bob'], search: '' }) },
  'search no terms': { data: () => repoData({ open: open([pr(3)]) }), filter: ['open'], view: viewOf({ filter: ['open'], people: [], search: '   ' }) },
};
for (const [name, c] of Object.entries(LIST_CASES)) {
  const data = c.data();
  const view = c.view ? c.view(data) : null;
  html(`list ${name}`, () => call('prListHtml', data, c.filter, NOW, view), () => <PrList data={data} filter={c.filter} now={NOW} view={view} deps={DEPS} />);
  html(`footer ${name}`, () => call('prFooterHtml', data, c.filter, { narrowed: !!view?.narrowed }), () => <PrFooter data={data} filter={c.filter} narrowed={!!view?.narrowed} />);
  html(`search status ${name}`, () => call('prSearchStatusHtml', data, view), () => <PrSearchStatus data={data} view={view} />);
}
html('footer default options', () => call('prFooterHtml', repoData({}, { loaded: true, items: [], totalCount: 3, hasNextPage: true }), ['merged']), () => <PrFooter data={repoData({}, { loaded: true, items: [], totalCount: 3, hasNextPage: true })} filter={['merged']} />);
html('footer narrowed no more', () => call('prFooterHtml', repoData({}, { loaded: true, items: [pr(1)], totalCount: 1 }), ['closed', 'merged'], { narrowed: true }), () => <PrFooter data={repoData({}, { loaded: true, items: [pr(1)], totalCount: 1 })} filter={['closed', 'merged']} narrowed />);
html('footer both states', () => call('prFooterHtml', repoData({}, { loaded: false }), ['closed', 'merged']), () => <PrFooter data={repoData({}, { loaded: false })} filter={['closed', 'merged']} />);
html('footer no page states', () => call('prFooterHtml', repoData({}), ['open']), () => <PrFooter data={repoData({})} filter={['open']} />);
html('search status null view', () => call('prSearchStatusHtml', repoData({}), null), () => <PrSearchStatus data={repoData({})} view={null} />);

// -- Several repositories --

const API = '/code/api';
const WEB = '/code/web';
const DOCS = '/code/docs';
const REPO_OF = (name: string): PrRepo => ({ nameWithOwner: `acme/${name}`, url: '', canWrite: true, mergeMethods: ['merge'], defaultMethod: 'merge' });
const merged = (number: number, createdAt: string, extra: Record<string, unknown> = {}) => pr(number, { createdAt, state: 'MERGED', mergedAt: createdAt, ...extra });
const open3 = (number: number, createdAt: string, extra: Record<string, unknown> = {}) => pr(number, { createdAt, ...extra });

interface Spec { path: string; open?: PullRequest[] | null; page?: PullRequest[]; more?: boolean; total?: number; patch?: Record<string, unknown>; pagePatch?: Record<string, unknown>; expanded?: number[] }
let multiSeq = 0;
function multi(specs: Spec[], opts: { filter?: string[]; people?: string[]; search?: string; project?: string[] } = {}) {
  const id = `m${++multiSeq}`;
  const filter = opts.filter || ['open', 'draft'];
  const state = unchecked<Record<string, unknown> & { repos: Map<string, Data> }>(call('prTabState', id));
  Object.assign(state, { filter, people: opts.people || [], search: opts.search || '', repositories: specs.map(s => ({ path: s.path })), selectedRepo: must(specs[0]).path, selectedRepos: specs.map(s => s.path) });
  for (const spec of specs) {
    const data = unchecked<Data>(call('prRepoState', id, state, spec.path));
    data.open = spec.open === null ? null : (unchecked<Data['open']>(open(spec.open || [], { repo: REPO_OF(must(spec.path.split('/').pop())) })));
    if (spec.page) {
      data.page = { ...(unchecked<Data['page']>(call('prEmptyPage', filter.includes('merged') ? 'MERGED' : 'CLOSED'))), loaded: true, items: spec.page, totalCount: spec.total ?? spec.page.length, hasNextPage: !!spec.more, endCursor: spec.more ? 'c1' : null };
    }
    Object.assign(data, spec.patch || {});
    Object.assign(data.page, spec.pagePatch || {});
    for (const n of spec.expanded || []) (unchecked<Set<number>>(data.expanded)).add(n);
  }
  const project = { id, folders: (opts.project || specs.map(s => s.path)).map(p => ({ path: p })) };
  const entries = unchecked<MultiEntry[]>(call('prMultiEntries', project, state));
  const views = unchecked<MergedViews>(call('prMergeRepoViews', entries, state));
  return { entries, views, state: unchecked<{ filter: string[] }>(state) };
}

const renderErrorLike = (data: RepoData, entry: MultiEntry): ReactNode => {
  const titles: Record<string, string> = { 'gh-missing': 'The GitHub CLI is needed', 'gh-auth': 'Sign in to GitHub', 'no-github-remote': 'No GitHub remote', 'not-found': 'Repository not found on GitHub' };
  const title = titles[data.errorCode || ''] || 'The pull requests could not be read';
  const text = data.errorCode === 'no-github-remote' ? 'Pull requests are listed for repositories on GitHub, and this one has no GitHub remote.' : data.error;
  return (
    <div className="git-empty-state">
      <div className="pr-error-repo"><PrRepoTag tag={entry.tag} /></div>
      <div className="git-empty-title">{title}</div>
      <div>{text || ''}</div>
      <button type="button" className="ws-btn ws-btn--sm" data-act="retry" data-repo={entry.index}>Try again</button>
    </div>
  );
};

const MULTI: Record<string, () => ReturnType<typeof multi>> = {
  'two open': () => multi([{ path: API, open: [open3(3, '2026-03-05T09:00:00Z'), open3(2, '2026-03-01T09:00:00Z')] }, { path: WEB, open: [open3(3, '2026-03-05T09:00:00Z'), open3(9, '2026-03-10T09:00:00Z', { isDraft: true })] }]),
  'expanded in one': () => multi([{ path: API, open: [open3(3, '2026-03-05T09:00:00Z')] }, { path: WEB, open: [open3(3, '2026-03-04T09:00:00Z')], expanded: [3] }]),
  'title edit': () => multi([{ path: API, open: [open3(3, '2026-03-05T09:00:00Z')], patch: { titleEdit: { number: 3, busy: false, error: 'nope' }, drafts: new Map([['title:3', 'New']]) } }, { path: WEB, open: [open3(3, '2026-03-04T09:00:00Z')] }]),
  'merged held': () => multi([
    { path: API, open: [], page: [merged(20, '2026-03-20T00:00:00Z'), merged(10, '2026-03-10T00:00:00Z')], more: true, total: 30 },
    { path: WEB, open: [], page: [merged(15, '2026-03-15T00:00:00Z'), merged(5, '2026-03-05T00:00:00Z')], more: false, total: 2 },
  ], { filter: ['merged'] }),
  'merged no more': () => multi([
    { path: API, open: [], page: [merged(20, '2026-03-20T00:00:00Z')], more: false, total: 1 },
    { path: WEB, open: [open3(4, '2026-03-04T09:00:00Z')], page: [merged(15, '2026-03-15T00:00:00Z')], more: false, total: 1 },
  ], { filter: ['open', 'merged'] }),
  'merged loading': () => multi([
    { path: API, open: [], page: [merged(20, '2026-03-20T00:00:00Z')], more: true, total: 30, pagePatch: { loading: true } },
    { path: WEB, open: [], page: [merged(15, '2026-03-15T00:00:00Z')], more: true, total: 30 },
  ], { filter: ['merged'] }),
  'merged zero total': () => multi([{ path: API, open: [], page: [], more: false, total: 0 }, { path: WEB, open: [], page: [], more: false, total: 0 }], { filter: ['merged'] }),
  'page error': () => multi([
    { path: API, open: [], page: [merged(10, '2026-03-10T00:00:00Z')], more: false },
    { path: WEB, open: [], patch: { page: { ...unchecked<object>((unchecked<Fn>(L.prEmptyPage))('MERGED')), error: 'HTTP 502 <x> & "y"' } } },
  ], { filter: ['merged'] }),
  'page error only': () => multi([
    { path: API, open: [], patch: { page: { ...unchecked<object>((unchecked<Fn>(L.prEmptyPage))('MERGED')), error: 'HTTP 502' } } },
    { path: WEB, open: [], patch: { page: { ...unchecked<object>((unchecked<Fn>(L.prEmptyPage))('MERGED')), error: 'HTTP 503' } } },
  ], { filter: ['merged'] }),
  'page reading': () => multi([
    { path: API, open: [open3(4, '2026-03-04T09:00:00Z')] },
    { path: WEB, open: [] },
  ], { filter: ['open', 'merged'] }),
  'page reading and error': () => multi([
    { path: API, open: [], patch: { page: { ...unchecked<object>((unchecked<Fn>(L.prEmptyPage))('MERGED')), error: 'late' } } },
    { path: WEB, open: [] },
  ], { filter: ['merged'] }),
  'narrowed people': () => multi([
    { path: API, open: [], page: [merged(10, '2026-03-10T00:00:00Z', { author: 'bob' })], more: true },
    { path: WEB, open: [open3(3, '2026-03-04T09:00:00Z', { author: 'bob' }), open3(2, '2026-03-03T09:00:00Z', { author: 'alice' })], page: [], more: true },
  ], { filter: ['open', 'merged'], people: ['bob'] }),
  'failed one among others': () => multi([
    { path: API, open: [open3(3, '2026-03-05T09:00:00Z')] },
    { path: WEB, open: null, patch: { error: 'Sign in to GitHub <now> & "again"', errorCode: 'gh-auth' } },
  ]),
  'failed no message': () => multi([{ path: API, open: [open3(3, '2026-03-05T09:00:00Z')] }, { path: WEB, open: null, patch: { error: null, errorCode: 'x', loading: false } }]),
  'all failed': () => multi([
    { path: API, open: null, patch: { error: 'Sign in to GitHub', errorCode: 'gh-auth' } },
    { path: WEB, open: null, patch: { error: 'No remote', errorCode: 'no-github-remote' } },
    { path: DOCS, open: null, patch: { error: 'Boom <1>', errorCode: 'weird' } },
  ]),
  'all reading': () => multi([{ path: API, open: null, patch: { loading: true } }, { path: WEB, open: null, patch: { loading: true } }]),
  'one reading one failed': () => multi([{ path: API, open: null, patch: { loading: true } }, { path: WEB, open: null, patch: { error: 'x', errorCode: 'gh-auth' } }]),
  'one read one reading': () => multi([{ path: API, open: [open3(3, '2026-03-05T09:00:00Z')] }, { path: WEB, open: null, patch: { loading: true } }]),
  'read one reading empty': () => multi([{ path: API, open: [] }, { path: WEB, open: null, patch: { loading: true } }]),
  'empty': () => multi([{ path: API, open: [] }, { path: WEB, open: [] }]),
  'empty people': () => multi([{ path: API, open: [open3(3, '2026-03-05T09:00:00Z', { author: 'bob' })] }, { path: WEB, open: [] }], { people: ['zed', 'amy'] }),
  truncated: () => multi([{ path: API, open: [open3(3, '2026-03-05T09:00:00Z')], patch: { open: open([open3(3, '2026-03-05T09:00:00Z')], { repo: REPO_OF('api'), truncated: true }) } }, { path: WEB, open: [open3(2, '2026-03-04T09:00:00Z')] }]),
  'search unread': () => multi([
    { path: API, open: [open3(3, '2026-03-05T09:00:00Z', { title: 'Add login' })] },
    { path: WEB, open: [open3(3, '2026-03-04T09:00:00Z', { title: 'Fix login' }), open3(4, '2026-03-03T09:00:00Z', { title: 'Docs' })] },
  ], { search: 'login' }),
  'search matched': () => multi([
    { path: API, open: [open3(3, '2026-03-05T09:00:00Z', { title: 'Add login' })], patch: { texts: TEXTS({ 3: { body: '', comments: ['login'], files: [] } }) } },
    { path: WEB, open: [open3(3, '2026-03-04T09:00:00Z', { title: 'Docs' }), open3(4, '2026-03-03T09:00:00Z', { title: 'More' })], patch: { texts: TEXTS({ 3: { body: 'the login page', comments: [], files: ['login.sql', 'a.sql'] }, 4: { body: '', comments: [], files: [] } }) } },
  ], { search: 'login' }),
  'search failed texts': () => multi([
    { path: API, open: [open3(3, '2026-03-05T09:00:00Z', { title: 'Add' })], patch: { texts: TEXTS({}, [3], 'rate limited <b>') } },
    { path: WEB, open: [open3(4, '2026-03-03T09:00:00Z', { title: 'Docs' })], patch: { texts: TEXTS({ 4: { body: '', comments: [], files: [] } }) } },
  ], { search: 'login' }),
  'search no match': () => multi([
    { path: API, open: [open3(3, '2026-03-05T09:00:00Z', { title: 'Add' })], patch: { texts: TEXTS({ 3: { body: '', comments: [], files: [] } }) } },
    { path: WEB, open: [], patch: { texts: TEXTS({}) } },
  ], { search: 'zzz' }),
  'closed and merged mixed': () => multi([
    { path: API, open: [open3(8, '2026-03-08T09:00:00Z')], page: [merged(20, '2026-03-20T00:00:00Z', { state: 'CLOSED', closedAt: '2026-03-21T00:00:00Z' })], more: false },
    { path: WEB, open: [], page: [merged(15, '2026-03-15T00:00:00Z')], more: true, total: 20 },
  ], { filter: ['open', 'closed', 'merged'] }),
  'single entry': () => multi([{ path: API, open: [open3(3, '2026-03-05T09:00:00Z')] }]),
  'extra project folder color': () => multi([{ path: API, open: [open3(3, '2026-03-05T09:00:00Z')] }, { path: WEB, open: [open3(2, '2026-03-04T09:00:00Z')] }], { project: [DOCS, WEB, API] }),
};
for (const [name, make] of Object.entries(MULTI)) {
  const m = make();
  html(`multi list ${name}`, () => call('prMultiListHtml', m.entries, m.views, m.state, NOW),
    () => <PrMultiList entries={m.entries} merged={m.views} state={m.state} now={NOW} deps={DEPS} renderError={renderErrorLike} />);
  for (const narrowed of [false, true]) {
    html(`multi footer ${name} narrowed ${narrowed}`, () => call('prMultiFooterHtml', m.entries, m.views, m.state.filter, { narrowed }),
      () => <PrMultiFooter entries={m.entries} merged={m.views} filter={m.state.filter} narrowed={narrowed} />);
  }
  html(`multi footer ${name} default`, () => call('prMultiFooterHtml', m.entries, m.views, m.state.filter), () => <PrMultiFooter entries={m.entries} merged={m.views} filter={m.state.filter} />);
  json(`multi summary ${name}`, () => call('prMultiSummaryText', m.entries), () => prMultiSummaryText(m.entries));
  m.entries.forEach((entry, i) => {
    html(`multi error line ${name} ${i}`, () => call('prMultiErrorLineHtml', entry), () => <PrMultiErrorLine entry={entry} />);
  });
}
html('multi footer open filter only', () => { const m = must(MULTI['two open'])(); return call('prMultiFooterHtml', m.entries, m.views, ['open']); },
  () => { const m = must(MULTI['two open'])(); return <PrMultiFooter entries={m.entries} merged={m.views} filter={['open']} />; });

// ---- What is compared ----

function shape(kind: Kind, value: unknown): Record<string, unknown> {
  if (kind === 'html') return { normalizedHtml: golden.normalizeHtml(String(value)) };
  return { value: value === undefined ? null : JSON.parse(JSON.stringify(value)) };
}

function collect(side: 'legacy' | 'react'): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const c of cases) {
    if (c.name in out) throw new Error(`duplicate case ${c.name}`);
    out[c.name] = shape(c.kind, c[side]());
  }
  return out;
}

test('the list: the builders of tab.ts (the legacy names) match the golden', { skip, timeout: 120_000 }, () => {
  golden.matchGolden('list', { cases: collect('legacy') }, { dir: GOLDENS });
});

test('the list: the React components and helpers match the golden', { skip, timeout: 120_000 }, () => {
  golden.matchGolden('list', { cases: collect('react') }, { dir: GOLDENS });
});
