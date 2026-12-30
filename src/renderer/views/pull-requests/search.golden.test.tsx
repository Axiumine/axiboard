// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Pull Requests view's search, People filter and Prompt menu
// (pull-request-search.js) against their typed rewrite (search.ts, search-marked.tsx).
// The goldens are what the legacy functions give for the inputs of
// test/pull-request-search.test.js and more: testing/golden/r10/__goldens__/
// search.json (written when missing or with UPDATE_GOLDENS=1). The TypeScript
// functions must give the same (deepEqual); the Marked component, rendered with
// renderToStaticMarkup and normalized, must equal the legacy prMarkHtml markup.
// Run: npx vitest run src/renderer/views/pull-requests/search.golden.test.tsx
/// <reference types="node" />
import { golden } from '../../../../testing/golden-api';
import '../../../../testing/pull-requests-page-setup';
import { test, expect } from 'vitest';
import path from 'node:path';
import { createRequire } from 'node:module';
import { renderToStaticMarkup } from 'react-dom/server';
import * as search from './search';
import { prMarkIn } from '../../../../testing/pull-requests-mark-dom';
import { Marked as MarkedComponent } from './search-marked';
import { must } from '../../../../testing/must';
import { unchecked } from '../../../../testing/stand-in';
import { setInnerHtml } from '../../../../testing/test-dom';

const require = createRequire(import.meta.url);
// The module, with the DOM marking the view no longer runs (testing/pull-requests-mark-dom.ts).
const ts = { ...search, prMarkIn };
const GOLDENS = path.join(import.meta.dirname, '../../../../testing/golden/r10/__goldens__');
const skip = !!golden.missingDeps();

// The legacy file (pull-request-search.js) is deleted; its goldens stay, captured from it (git history has that side).
const legacy = ts;

// ---- Inputs (those of test/pull-request-search.test.js, and more) ----

const PR = { number: 12, title: 'Add the login page', updatedAt: '2026-03-01T10:00:00Z' };
const TEXTS = {
  number: 12,
  updatedAt: '2026-03-01T10:00:00Z',
  body: 'Uses the session table.',
  comments: ['Please rename the TABLE', 'ok'],
  files: ['db/001_sessions.sql', 'src/login.js'],
};

const SEARCHES = [
  '',
  '   ',
  'login',
  'LOGIN',
  'table',
  '*.sql',
  'login *.sql',
  'login *.py',
  '#12',
  '#13',
  '#x',
  'SELECT',
  '  login "two words" *.sql #12 Login migrations/*.sql ',
  '"half open',
  '""',
  '"quoted *.sql"',
  '"a" a',
  'migrations/*.sql',
  '/migrations/*.sql',
  'src/**/*.test.js',
  '**/x',
  'a**b',
  'file?.txt',
  'a+b(*).txt',
  'log login',
  '<b> & "q"',
  "it's",
];

const FILES = ['db/migrations/001_init.sql', 'SCHEMA.SQL', 'db/notes.sql.md', 'migrations/001.sql', 'migrations/old/001.sql', 'db/migrations/001.sql', 'src/a/b/c.test.js', 'src/c.test.js', 'file1.txt', 'a+b(1).txt', 'x', '', 'src/login.js', 'db/001_sessions.sql'];

const TEXTS_CASES: Record<string, unknown> = {
  none: null,
  full: TEXTS,
  empty: {},
  'no lists': { body: null, comments: null, files: null },
  'odd comments': { body: 'B', comments: [1, null, 'Login'], files: [] },
  'only files': { files: ['src/login.js', 'README.md'] },
};
const PRS: Record<string, unknown> = {
  pr: PR,
  'no title': { number: 3 },
  'null title': { number: 3, title: null },
  'other number': { number: 13, title: 'Add the Table' },
  empty: {},
};

const MARK_TEXTS = ['Login and logout', '<b>Login</b> & more', 'plain', '', 'a"b\'c', '001.sql', 'Log login LOGIN', 'x log', 'login'];

const ITEMS = [{ author: 'bob', authorAvatar: null }, { author: 'carol' }, { author: 'bob', authorAvatar: 'https://a/bob' }, { author: 'me', viewerDidAuthor: true }, { author: 'alice' }, { author: null }, {}, { author: 'Zed' }];
const CHOSEN = [[], ['dave'], ['bob', 'dave'], ['me']];
const PEOPLE = [[], ['bob'], ['bob', 'alice'], ['bob', 'alice', 'me'], null, undefined];

const REPO = { nameWithOwner: 'acme/widgets', url: 'https://github.com/acme/widgets' };
const REPOS: Record<string, unknown> = {
  github: REPO,
  enterprise: { nameWithOwner: 'team/app', url: 'https://git.example.com/team/app' },
  'no url': { nameWithOwner: 'a/b' },
  'bad url': { nameWithOwner: 'a/b', url: 'not a url' },
  'no name': { url: 'https://git.example.com/x' },
  empty: {},
  none: null,
};
const LIST = [{ number: 12, title: 'Add the login page ' }, { number: 7, title: 'Fix the build' }, { number: 9 }, { number: 1.5, title: 'skip' }, null, { title: 'no number' }];

// ---- The characterization: every function's outputs for these inputs ----

type Api = typeof ts;

/** A search with its patterns as plain data (a RegExp is not JSON). */
function plainSearch(s: ReturnType<Api['prParseSearch']>): unknown {
  return { raw: s.raw, terms: s.terms.map((t) => (t.kind === 'glob' ? { ...t, re: { source: t.re.source, flags: t.re.flags } } : t)) };
}

function jsdomDocument(): Document {
  const { JSDOM } = unchecked<{ JSDOM: new (html: string) => { window: { document: Document } } }>(require('jsdom'));
  return new JSDOM('<!doctype html><body></body></html>').window.document;
}

function characterize(api: Api, escape: (t: unknown) => string): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const parsed = new Map(SEARCHES.map((s) => [s, api.prParseSearch(s)]));

  out.prGlobRegExp = Object.fromEntries(
    ['*.sql', 'a?b', '**/x', 'a**b', 'a+b(*).txt', '', null, 'x.y'].map((p) => {
      const re = api.prGlobRegExp(p);
      return [String(p), { source: re.source, flags: re.flags, tests: FILES.filter((f) => re.test(f)) }];
    }),
  );
  out.prParseSearch = Object.fromEntries(SEARCHES.map((s) => [JSON.stringify(s), plainSearch(must(parsed.get(s)))]));
  out.prParseSearchOddInputs = [null, undefined, 0, 12].map((v) => plainSearch(api.prParseSearch(v)));

  out.prGlobMatches = Object.fromEntries(
    SEARCHES.flatMap((s) => {
      const globs = must(parsed.get(s)).terms.filter((t) => t.kind === 'glob');
      return globs.map((t, i) => [`${JSON.stringify(s)}#${i}`, FILES.map((f) => [f, api.prGlobMatches(unchecked<Parameters<Api['prGlobMatches']>[0]>(t), f)])]);
    }),
  );
  out.prGlobMatchesOddPath = (() => {
    const t = unchecked<Parameters<Api['prGlobMatches']>[0]>(must(parsed.get('*.sql')).terms[0]);
    return [null, undefined, 0].map((p) => api.prGlobMatches(t, p));
  })();

  const match: Record<string, unknown> = {};
  for (const [pn, pr] of Object.entries(PRS))
    for (const [tn, texts] of Object.entries(TEXTS_CASES))
      for (const s of SEARCHES) {
        match[`${pn} | ${tn} | ${JSON.stringify(s)}`] = api.prSearchMatch(unchecked(pr), unchecked(texts), must(parsed.get(s)));
      }
  match['no search | null'] = api.prSearchMatch(PR, TEXTS, null);
  match['no search | undefined'] = api.prSearchMatch(PR, null, undefined);
  out.prSearchMatch = match;

  out.prTextsStale = {
    'no texts': api.prTextsStale(null, PR),
    same: api.prTextsStale(TEXTS, PR),
    behind: api.prTextsStale(TEXTS, { ...PR, updatedAt: '2026-03-02T00:00:00Z' }),
    newer: api.prTextsStale({ ...TEXTS, updatedAt: '2026-03-05T00:00:00Z' }, PR),
    'row without date': api.prTextsStale(TEXTS, { number: 1 }),
    'texts without date': api.prTextsStale({ body: 'x' }, PR),
    undefined: api.prTextsStale(undefined, PR),
  };

  out.prSearchWhereText = [
    undefined,
    null,
    {},
    { title: true, body: false, comments: 0, files: [] },
    { body: true, comments: 0, files: [] },
    { body: true, comments: 1, files: ['a'] },
    { body: false, comments: 2, files: ['a', 'b'] },
    { body: true, comments: 3, files: ['a', 'b', 'c'] },
    { comments: 1 },
    { files: ['a'] },
    { comments: 1, files: ['a'] },
    { body: true, files: ['a', 'b'] },
  ].map((w) => [w ?? null, api.prSearchWhereText(unchecked(w))]);

  out.prSearchEscape = [...MARK_TEXTS, null, undefined, 0, '&amp; <>"'].map((t) => [t ?? null, escape(t)]);

  const marks: Record<string, unknown> = {};
  const ranges: Record<string, unknown> = {};
  for (const s of SEARCHES)
    for (const t of MARK_TEXTS) {
      const key = `${JSON.stringify(s)} | ${JSON.stringify(t)}`;
      ranges[key] = api.prSearchRanges(t, must(parsed.get(s)));
      marks[key] = {
        html: api.prMarkHtml(t, must(parsed.get(s))),
        wholeHtml: api.prMarkHtml(t, must(parsed.get(s)), { whole: true }),
      };
    }
  out.prSearchRanges = { ...ranges, 'no search': api.prSearchRanges('login', null), 'undefined search': api.prSearchRanges('login', undefined), 'null text': api.prSearchRanges(null, parsed.get('login')) };
  out.prMarkHtml = { ...marks, 'null text': { html: api.prMarkHtml(null, parsed.get('login')), wholeHtml: api.prMarkHtml(null, parsed.get('login'), { whole: true }) }, 'no search': { html: api.prMarkHtml('a<b', null) } };

  out.prFileHit = Object.fromEntries(SEARCHES.map((s) => [JSON.stringify(s), FILES.map((f) => [f, api.prFileHit(f, must(parsed.get(s)))])]));
  out.prFileHitNoSearch = [api.prFileHit('a', null), api.prFileHit('a', undefined)];

  out.prMarkIn = (() => {
    const doc = jsdomDocument();
    const cases: Record<string, unknown> = {};
    const markupOf = ['<p>Login and <b>logout</b> &amp; LOGIN</p>', '<p>Already <mark class="pr-hit">login</mark> marked, login again</p>', '<textarea>login</textarea><input value="login"><script>login()</script><style>.login{}</style><p>login</p>', '<pre><code>function login() {}</code></pre><p>nothing here</p>', ''];
    for (const s of ['login', 'log login', '*.sql', '', '<b>'])
      markupOf.forEach((html, i) => {
        const root = doc.createElement('div');
        setInnerHtml(root, html);
        const count = api.prMarkIn(root, parsed.get(s) ?? api.prParseSearch(s));
        cases[`${JSON.stringify(s)} | markup ${i}`] = { count, innerHtml: root.innerHTML };
      });
    const a = doc.createElement('div');
    a.innerHTML = '<p>login</p>';
    const b = doc.createElement('div');
    b.innerHTML = '<p>no</p><p>login login</p>';
    cases['several roots (array)'] = { count: api.prMarkIn([a, b], api.prParseSearch('login')), innerHtml: [a.innerHTML, b.innerHTML] };
    cases['empty list'] = { count: api.prMarkIn([], api.prParseSearch('login')) };
    cases['null roots'] = { count: api.prMarkIn(null, api.prParseSearch('login')) };
    return cases;
  })();

  out.prPeopleChoices = Object.fromEntries(CHOSEN.map((c) => [JSON.stringify(c), api.prPeopleChoices(ITEMS, c)]));
  out.prPeopleChoicesOdd = { 'no items': api.prPeopleChoices(null, ['x']), 'undefined chosen': api.prPeopleChoices(ITEMS), 'null chosen': api.prPeopleChoices([], null), empty: api.prPeopleChoices([]) };
  out.prPeopleLabel = PEOPLE.map((p) => [p ?? null, api.prPeopleLabel(p)]);
  out.prTogglePerson = [
    [['bob'], 'alice'],
    [['bob', 'alice'], 'bob'],
    [[], 'x'],
    [null, 'x'],
    [undefined, 'x'],
    [['x'], 'x'],
  ].map(([p, l]) => [p ?? null, l, api.prTogglePerson(unchecked<string[] | null>(p), String(l))]);
  out.prByPeople = [{ author: 'bob' }, { author: null }, {}].flatMap((pr) => PEOPLE.map((p) => [pr, p ?? null, api.prByPeople(pr, p)]));

  out.PR_PROMPTS = api.PR_PROMPTS;
  out.prRepoRef = Object.fromEntries(Object.entries(REPOS).map(([k, r]) => [k, api.prRepoRef(unchecked(r))]));
  const prompts: Record<string, unknown> = {};
  for (const [rn, repo] of Object.entries(REPOS))
    for (const kind of ['numbers', 'titles', 'other']) {
      prompts[`${rn} | ${kind} | list`] = api.prPromptText(kind, LIST, unchecked(repo));
      prompts[`${rn} | ${kind} | one`] = api.prPromptText(kind, LIST.slice(0, 1), unchecked(repo));
      prompts[`${rn} | ${kind} | none`] = api.prPromptText(kind, [], unchecked(repo));
    }
  prompts['null prs'] = api.prPromptText('numbers', null, REPO);
  prompts['undefined prs'] = api.prPromptText('titles', undefined, REPO);
  out.prPromptText = prompts;
  return out;
}

// ---- The Marked component ----

function markedCases(): Array<[string, string, unknown, string, boolean]> {
  const cases: Array<[string, string, unknown, string, boolean]> = [];
  for (const s of SEARCHES) for (const t of MARK_TEXTS) for (const whole of [false, true]) cases.push([`${JSON.stringify(s)} | ${JSON.stringify(t)} | ${whole ? 'whole' : 'words'}`, s, t, '', whole]);
  return cases;
}

function legacyMarked(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, s, t, , whole] of markedCases()) {
    out[key] = golden.normalizeHtml(legacy.prMarkHtml(t, legacy.prParseSearch(s), { whole }));
  }
  return out;
}

function reactMarked(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, s, t, , whole] of markedCases()) {
    out[key] = golden.normalizeHtml(
      renderToStaticMarkup(
        <span>
          <MarkedComponent text={t} search={ts.prParseSearch(s)} whole={whole} />
        </span>,
      ).replace(/^<span>|<\/span>$/g, ''),
    );
  }
  return out;
}

test('search: prMarkHtml (the legacy builder name) matches the golden of the legacy one', { skip }, () => {
  golden.matchGolden('search', { functions: characterize(ts, ts.prSearchEscape), marked: legacyMarked() }, { dir: GOLDENS });
});

test('search: the typed functions and the Marked component match the golden', { skip }, () => {
  golden.matchGolden('search', { functions: characterize(ts, ts.prSearchEscape), marked: reactMarked() }, { dir: GOLDENS });
});

test('search: Marked equals the string prMarkHtml returns, rendered', { skip }, () => {
  const html = renderToStaticMarkup(<MarkedComponent text={'<b>Login</b> & more'} search={ts.prParseSearch('log login')} />);
  expect(html).toBe(legacy.prMarkHtml('<b>Login</b> & more', legacy.prParseSearch('log login')));
});
