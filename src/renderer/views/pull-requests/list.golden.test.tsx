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
import * as Tab from './tab';
import type { ReactElement, ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { PrBadges, PrFooter, PrLinkTools, PrList, PrMultiErrorLine, PrMultiFooter, PrMultiList, PrRepoTag, PrRow, PrSearchStatus, PrTitleEdit, type ListDeps } from './list';
import {
  PR_ICONS,
  plural,
  prCanEdit,
  prEmptyText,
  prFilterLabel,
  prIsDefaultFilter,
  prMergeBlock,
  prMergeLists,
  prMultiSummaryText,
  prPageStates,
  prRelative,
  prRowMenuItems,
  prStatus,
  prToggleFilter,
  prVisible,
  prWebTitle,
  prWebUrl,
  prWhenText,
  prWordList,
  type MultiEntry,
  type PrRepo,
  type PullRequest,
  type RepoData,
  type RowMenuActions,
} from './list-helpers';
import { must } from '../../../../testing/must';
import { unchecked } from '../../../../testing/stand-in';
import { ICONS, call } from '../../../../testing/pull-requests-list-golden-page';
import { LIST_CASES, ROWS, repoData } from '../../../../testing/pull-requests-list-golden-cases';
import { MULTI } from '../../../../testing/pull-requests-list-golden-multi';
import { pr, REPO, URL4, PRS, FILTERS, TOGGLES, WORDS, ISOS, WHENS, EDITS, BLOCKS, BADGES, EDITS_TITLE, TAGS } from './list.golden.scenarios';

const GOLDENS = path.join(import.meta.dirname, '../../../../testing/golden/r10/__goldens__');
const skip = !!golden.missingDeps();
const NOW = new Date('2026-04-01T00:00:00Z');

const DEPS: ListDeps = {
  icons: ICONS,
  markHtml: (text, search) => String(call('prMarkHtml', text, search)),
  whereText: (where) => String(call('prSearchWhereText', where)),
};

// ---- Cases ----

type Kind = 'html' | 'json';
interface Case {
  name: string;
  kind: Kind;
  legacy: () => unknown;
  react: () => unknown;
}

const cases: Case[] = [];
const html = (name: string, legacy: () => unknown, react: () => ReactElement | null) => cases.push({ name, kind: 'html', legacy, react: () => renderToStaticMarkup(react() ?? <></>) });
const json = (name: string, legacy: () => unknown, react: () => unknown) => cases.push({ name, kind: 'json', legacy, react });

// -- Pure helpers --

const filterName = (f: readonly string[] | null | undefined) => (f == null ? String(f) : `[${f.join(',')}]`);

for (const [name, p] of Object.entries(PRS)) {
  json(
    `status ${name}`,
    () => call('prStatus', p),
    () => prStatus(p),
  );
  for (const f of FILTERS)
    json(
      `visible ${name} ${filterName(f)}`,
      () => call('prVisible', p, f),
      () => prVisible(p, f),
    );
}
for (const f of FILTERS) {
  json(
    `page states ${filterName(f)}`,
    () => call('prPageStates', f),
    () => prPageStates(f),
  );
  json(
    `filter label ${filterName(f)}`,
    () => call('prFilterLabel', f),
    () => prFilterLabel(f),
  );
  json(
    `is default filter ${filterName(f)}`,
    () => call('prIsDefaultFilter', f),
    () => prIsDefaultFilter(f),
  );
  json(
    `empty text ${filterName(f)}`,
    () => call('prEmptyText', f),
    () => prEmptyText(f),
  );
  json(
    `empty text people ${filterName(f)}`,
    () => call('prEmptyText', f, { people: ['ana'], search: '  fix <x>  ' }),
    () => prEmptyText(f, { people: ['ana'], search: '  fix <x>  ' }),
  );
}
json(
  'empty text people and search',
  () => call('prEmptyText', ['open', 'draft'], { people: ['ana', 'bob', 'cy'], search: 'login' }),
  () => prEmptyText(['open', 'draft'], { people: ['ana', 'bob', 'cy'], search: 'login' }),
);
json(
  'empty text two people',
  () => call('prEmptyText', ['merged'], { people: ['ana', 'bob'], search: '   ' }),
  () => prEmptyText(['merged'], { people: ['ana', 'bob'], search: '   ' }),
);
json(
  'empty text null options',
  () => call('prEmptyText', ['open'], { people: null, search: null }),
  () => prEmptyText(['open'], { people: null, search: null }),
);

for (const [f, key] of TOGGLES)
  json(
    `toggle ${filterName(f)} ${key}`,
    () => call('prToggleFilter', f, key),
    () => prToggleFilter(f, key),
  );

for (const w of WORDS)
  json(
    `word list ${w.length}`,
    () => call('prWordList', w),
    () => prWordList(w),
  );
for (const n of [0, 1, 2, 11])
  json(
    `plural ${n}`,
    () => call('prPlural', n, 'file'),
    () => plural(n, 'file'),
  );

const LISTS: Record<string, [(PullRequest | null)[] | null | undefined, (PullRequest | null)[] | null | undefined, readonly string[] | null | undefined]> = {
  'open and page': [
    [pr(3), pr(9, { isDraft: true }), pr(1)],
    [pr(7, { state: 'MERGED' }), pr(5, { state: 'CLOSED' }), pr(3)],
    ['open', 'draft', 'closed', 'merged'],
  ],
  'open only filter': [[pr(3), pr(9, { isDraft: true }), pr(1)], [pr(7, { state: 'MERGED' }), pr(5, { state: 'CLOSED' }), pr(3)], ['open']],
  'merged only filter': [[pr(3), pr(9, { isDraft: true }), pr(1)], [pr(7, { state: 'MERGED' }), pr(5, { state: 'CLOSED' }), pr(3)], ['merged']],
  'nulls and holes': [[null, pr(2)], [pr(2, { title: 'duplicate' }), null], ['open']],
  'null lists': [null, undefined, ['open']],
  'no filter': [[pr(2)], [], null],
  'same date by number': [[pr(2, { createdAt: '2026-03-01T00:00:00Z' }), pr(8, { createdAt: '2026-03-01T00:00:00Z' }), pr(5, { createdAt: '2026-03-01T00:00:00Z' })], [], ['open']],
  'missing dates': [[pr(2, { createdAt: null }), pr(8, { createdAt: undefined }), pr(5)], [], ['open']],
};
for (const [name, [open, page, f]] of Object.entries(LISTS)) {
  json(
    `merge lists ${name}`,
    () => unchecked<PullRequest[]>(call('prMergeLists', open, page, f)).map((p) => [p.number, p.title ?? null]),
    () => prMergeLists(open, page, f).map((p) => [p.number, p.title ?? null]),
  );
}

ISOS.forEach((iso, i) =>
  json(
    `relative ${i}`,
    () => call('prRelative', iso, NOW),
    () => prRelative(iso, NOW),
  ),
);
for (const [name, p] of Object.entries(WHENS))
  json(
    `when ${name}`,
    () => call('prWhenText', p, NOW),
    () => prWhenText(p, NOW),
  );

for (const [name, [p, repo]] of Object.entries(EDITS))
  json(
    `can edit ${name}`,
    () => call('prCanEdit', p, repo),
    () => prCanEdit(p, repo),
  );

for (const [name, [p, repo]] of Object.entries(BLOCKS))
  json(
    `merge block ${name}`,
    () => call('prMergeBlock', p, repo),
    () => prMergeBlock(p, repo),
  );

/** What a menu is: its items as plain values, and what each click calls. */
function menuShape(items: unknown): unknown {
  const calls: string[] = [];
  const list = unchecked<{ sep?: boolean; label?: string; icon?: string; disabled?: boolean; danger?: boolean; onClick?: () => void }[]>(items);
  return {
    items: list.map((i) => (i.sep ? { sep: true } : { label: i.label, icon: i.icon, disabled: i.disabled, danger: !!i.danger })),
    clicks: list
      .filter((i) => !i.sep)
      .map((i) => {
        i.onClick?.();
        return calls.length;
      }),
    calls,
  };
}
const NAMES = ['reopen', 'ready', 'draft', 'base', 'close'] as const;
function recorded(): { actions: RowMenuActions; seen: string[] } {
  const seen: string[] = [];
  const actions: RowMenuActions = {};
  for (const n of NAMES)
    actions[n] = () => {
      seen.push(n);
    };
  return { actions, seen };
}
const MENUS: Record<string, [PullRequest, PrRepo | null]> = {
  open: [pr(1), REPO],
  draft: [pr(1, { isDraft: true }), REPO],
  closed: [pr(1, { state: 'CLOSED' }), REPO],
  merged: [pr(1, { state: 'MERGED' }), REPO],
  'closed reader': [pr(1, { state: 'CLOSED' }), { ...REPO, canWrite: false }],
  'closed reader can reopen': [pr(1, { state: 'CLOSED', viewerCanReopen: true }), { ...REPO, canWrite: false }],
  'open reader': [pr(1), { ...REPO, canWrite: false }],
  'open author': [pr(1, { viewerDidAuthor: true }), { ...REPO, canWrite: false }],
  'no repo': [pr(1), null],
};
for (const [name, [p, repo]] of Object.entries(MENUS)) {
  const run = (build: (a: RowMenuActions) => unknown) => {
    const { actions, seen } = recorded();
    const items = build(actions);
    const shape = unchecked<{ calls: string[] }>(menuShape(items));
    shape.calls.push(...seen);
    return shape;
  };
  json(
    `row menu ${name}`,
    () => run((a) => call('prRowMenuItems', p, repo, a)),
    () => run((a) => prRowMenuItems(p, repo, ICONS, a)),
  );
  json(
    `row menu no actions ${name}`,
    () => menuShape(call('prRowMenuItems', p, repo)),
    () => menuShape(prRowMenuItems(p, repo, ICONS)),
  );
}

const WEBS: unknown[] = [{ url: URL4 }, { url: 'http://git.example/a' }, { url: 'HTTPS://UP.example/x' }, { url: 'javascript:alert(1)' }, { url: 'ftp://x' }, { url: '' }, { url: null }, {}, null, undefined, { url: 4 }];
WEBS.forEach((p, i) =>
  json(
    `web url ${i}`,
    () => call('prWebUrl', p),
    () => prWebUrl(unchecked<PullRequest>(p)),
  ),
);
const TITLES: PullRequest[] = [pr(4), pr(4, { title: '' }), pr(4, { title: undefined }), pr(4, { title: '  padded  ' }), pr(12, { title: 'A <b>&"' })];
TITLES.forEach((p, i) =>
  json(
    `web title ${i}`,
    () => call('prWebTitle', p),
    () => prWebTitle(p),
  ),
);

json(
  'state icons',
  () => ['open', 'draft', 'closed', 'merged', 'filter', 'people', 'prompt'].map((k) => Tab.PR_ICONS[unchecked<'open'>(k)](13)),
  () => (['open', 'draft', 'closed', 'merged', 'filter', 'people', 'prompt'] as const).map((k) => PR_ICONS[k](13)),
);
json(
  'state icon default size',
  () => Tab.PR_ICONS.open(),
  () => PR_ICONS.open(),
);

// -- Badges, link tools, title edit, repo tag --

for (const [name, p] of Object.entries(BADGES))
  html(
    `badges ${name}`,
    () => call('prBadgesHtml', p),
    () => <PrBadges pr={p} />,
  );

const LINKS: Record<string, PullRequest> = {
  https: pr(4, { url: URL4 }),
  http: pr(4, { url: 'http://git.example.com/acme/widgets/pull/4' }),
  none: pr(4),
  javascript: pr(4, { url: 'javascript:alert(1)' }),
  quotes: pr(4, { url: 'https://github.com/a/b/pull/4?x="1"&y=<2>' }),
  'big number': pr(123456, { url: URL4 }),
  'upper scheme': pr(4, { url: 'HTTPS://github.com/a/b/pull/4' }),
};
for (const [name, p] of Object.entries(LINKS))
  html(
    `link tools ${name}`,
    () => call('prLinkToolsHtml', p),
    () => <PrLinkTools pr={p} icons={ICONS} />,
  );

for (const [name, edit] of Object.entries(EDITS_TITLE))
  html(
    `title edit ${name}`,
    () => call('prTitleEditHtml', pr(7), edit),
    () => <PrTitleEdit pr={pr(7)} edit={edit} icons={ICONS} />,
  );

for (const [name, tag] of Object.entries(TAGS))
  html(
    `repo tag ${name}`,
    () => call('prRepoTagHtml', tag),
    () => <PrRepoTag tag={tag} />,
  );

// -- Rows --

for (const [name, [p, o]] of Object.entries(ROWS)) {
  html(
    `row ${name}`,
    () => call('prRowHtml', p, { now: NOW, ...o }),
    () => <PrRow pr={p} deps={DEPS} now={NOW} {...o} />,
  );
}

// -- Lists --

for (const [name, c] of Object.entries(LIST_CASES)) {
  const data = c.data();
  const view = c.view ? c.view(data) : null;
  html(
    `list ${name}`,
    () => call('prListHtml', data, c.filter, NOW, view),
    () => <PrList data={data} filter={c.filter} now={NOW} view={view} deps={DEPS} />,
  );
  html(
    `footer ${name}`,
    () => call('prFooterHtml', data, c.filter, { narrowed: !!view?.narrowed }),
    () => <PrFooter data={data} filter={c.filter} narrowed={!!view?.narrowed} />,
  );
  html(
    `search status ${name}`,
    () => call('prSearchStatusHtml', data, view),
    () => <PrSearchStatus data={data} view={view} />,
  );
}
html(
  'footer default options',
  () => call('prFooterHtml', repoData({}, { loaded: true, items: [], totalCount: 3, hasNextPage: true }), ['merged']),
  () => <PrFooter data={repoData({}, { loaded: true, items: [], totalCount: 3, hasNextPage: true })} filter={['merged']} />,
);
html(
  'footer narrowed no more',
  () => call('prFooterHtml', repoData({}, { loaded: true, items: [pr(1)], totalCount: 1 }), ['closed', 'merged'], { narrowed: true }),
  () => <PrFooter data={repoData({}, { loaded: true, items: [pr(1)], totalCount: 1 })} filter={['closed', 'merged']} narrowed />,
);
html(
  'footer both states',
  () => call('prFooterHtml', repoData({}, { loaded: false }), ['closed', 'merged']),
  () => <PrFooter data={repoData({}, { loaded: false })} filter={['closed', 'merged']} />,
);
html(
  'footer no page states',
  () => call('prFooterHtml', repoData({}), ['open']),
  () => <PrFooter data={repoData({})} filter={['open']} />,
);
html(
  'search status null view',
  () => call('prSearchStatusHtml', repoData({}), null),
  () => <PrSearchStatus data={repoData({})} view={null} />,
);

// -- Several repositories --

const renderErrorLike = (data: RepoData, entry: MultiEntry): ReactNode => {
  const titles: Record<string, string> = { 'gh-missing': 'The GitHub CLI is needed', 'gh-auth': 'Sign in to GitHub', 'no-github-remote': 'No GitHub remote', 'not-found': 'Repository not found on GitHub' };
  const title = titles[data.errorCode || ''] || 'The pull requests could not be read';
  const text = data.errorCode === 'no-github-remote' ? 'Pull requests are listed for repositories on GitHub, and this one has no GitHub remote.' : data.error;
  return (
    <div className="git-empty-state">
      <div className="pr-error-repo">
        <PrRepoTag tag={entry.tag} />
      </div>
      <div className="git-empty-title">{title}</div>
      <div>{text || ''}</div>
      <button type="button" className="ws-btn ws-btn--sm" data-act="retry" data-repo={entry.index}>
        Try again
      </button>
    </div>
  );
};

for (const [name, make] of Object.entries(MULTI)) {
  const m = make();
  html(
    `multi list ${name}`,
    () => call('prMultiListHtml', m.entries, m.views, m.state, NOW),
    () => <PrMultiList entries={m.entries} merged={m.views} state={m.state} now={NOW} deps={DEPS} renderError={renderErrorLike} />,
  );
  for (const narrowed of [false, true]) {
    html(
      `multi footer ${name} narrowed ${narrowed}`,
      () => call('prMultiFooterHtml', m.entries, m.views, m.state.filter, { narrowed }),
      () => <PrMultiFooter entries={m.entries} merged={m.views} filter={m.state.filter} narrowed={narrowed} />,
    );
  }
  html(
    `multi footer ${name} default`,
    () => call('prMultiFooterHtml', m.entries, m.views, m.state.filter),
    () => <PrMultiFooter entries={m.entries} merged={m.views} filter={m.state.filter} />,
  );
  json(
    `multi summary ${name}`,
    () => call('prMultiSummaryText', m.entries),
    () => prMultiSummaryText(m.entries),
  );
  m.entries.forEach((entry, i) => {
    html(
      `multi error line ${name} ${i}`,
      () => call('prMultiErrorLineHtml', entry),
      () => <PrMultiErrorLine entry={entry} />,
    );
  });
}
html(
  'multi footer open filter only',
  () => {
    const m = must(MULTI['two open'])();
    return call('prMultiFooterHtml', m.entries, m.views, ['open']);
  },
  () => {
    const m = must(MULTI['two open'])();
    return <PrMultiFooter entries={m.entries} merged={m.views} filter={['open']} />;
  },
);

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
