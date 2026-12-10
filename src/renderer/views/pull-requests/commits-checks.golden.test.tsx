// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Commits and Checks tabs and GitHub's text of the Pull Requests detail
// view (pull-request-detail-view.js, pull-request-markdown.js) against their
// React rewrite (commits-checks.tsx, pr-markdown.tsx, commits-checks-helpers.ts).
// The goldens are what the legacy builders gave, run in a vm context before the
// legacy files went (git history has that side): testing/golden/r10/__goldens__/
// commits-checks.json. The React side is rendered with renderToStaticMarkup,
// normalized, and must equal them.
// Run: npx vitest run src/renderer/views/pull-requests/commits-checks.golden.test.tsx
/// <reference types="node" />
process.env.TZ = 'UTC';

import '../../../../testing/pull-requests-page-setup';
import { test } from 'vitest';
import path from 'node:path';
import { createRequire } from 'node:module';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  Checks, CheckDot, CheckIcon, Commits, When, LogText,
} from './commits-checks';
import {
  checksSummaryText, duration, formatRelative, labelStyle, logHtml,
  type Check, type ChecksEntry, type CommitsEntry, type Icons, type JobLog,
} from './commits-checks-helpers';
import {
  PR_PURIFY_OPTIONS, PR_SAFE_URI, PrEditor, quoteText, safeHtml, type PurifyLike, type EditorButton,
} from './pr-markdown';

const require = createRequire(import.meta.url);
interface Golden {
  missingDeps(): string;
  normalizeHtml(html: string): string;
  expectGolden(name: string, value: unknown, opts: { dir: string }): void;
  matchGolden(name: string, value: unknown, opts: { dir: string }): void;
}
// eslint-disable-next-line @typescript-eslint/no-require-imports
const golden = require('../../../../testing/golden/index.js') as Golden;

const GOLDENS = path.join(import.meta.dirname, '../../../../testing/golden/r10/__goldens__');
const skip = !!golden.missingDeps();
const NOW = new Date('2026-01-10T12:00:00Z');

// ---- The legacy builders, in a vm context ----

type Fn = (...args: unknown[]) => unknown;
type Legacy = Record<string, Fn>;
interface DomLike { createElement(tag: string): { textContent: string; innerHTML: string } }

function jsdomWindow(): { document: DomLike } {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { JSDOM } = require('jsdom') as { JSDOM: new (html: string) => { window: { document: DomLike } } };
  return new JSDOM('<!doctype html><body></body>').window;
}

const iconFn = (name: string) => (size: number) => `<svg data-icon="${name}" data-size="${size}"></svg>`;
const ICONS: Icons = new Proxy({}, { get: (_t, name: string) => iconFn(name) });

/**
 * The legacy builders each golden was captured from: the cases still name them (`legacy`), but the
 * legacy files are gone (git history has them and the capture). Calling one says so.
 */
function loadLegacy(_extra: Record<string, unknown> = {}): Legacy {
  return new Proxy({}, { get: () => () => { throw new Error('the legacy builders are gone: the golden holds what they gave'); } }) as Legacy;
}

/** A DOMPurify on its own jsdom window, as the page has it. */
function realPurify(): PurifyLike {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const factory = require('dompurify') as (window: unknown) => PurifyLike;
  return factory(jsdomWindow());
}

/** A stand-in that records what it was given, as the node test's one does. */
function fakePurify() {
  const calls: { html: string; options: unknown }[] = [];
  const hooks: string[] = [];
  const purify: PurifyLike = {
    addHook(name: string) { hooks.push(name); },
    sanitize(html, options) { calls.push({ html, options: optionsText(options) }); return `[clean]${html}[/clean]`; },
  };
  return { purify, calls, hooks };
}

function optionsText(options: typeof PR_PURIFY_OPTIONS) {
  return { ...options, ALLOWED_URI_REGEXP: `${options.ALLOWED_URI_REGEXP.source}/${options.ALLOWED_URI_REGEXP.flags}` };
}

// ---- Cases ----

type Kind = 'html' | 'raw' | 'json';
interface Case { name: string; kind: Kind; legacy: () => unknown; react: () => unknown }

const cases: Case[] = [];
const html = (name: string, legacy: () => unknown, react: () => ReactElement | null) =>
  cases.push({ name, kind: 'html', legacy, react: () => renderToStaticMarkup(react() ?? <></>) });
const raw = (name: string, legacy: () => unknown, react: () => unknown) => cases.push({ name, kind: 'raw', legacy, react });
const json = (name: string, legacy: () => unknown, react: () => unknown) => cases.push({ name, kind: 'json', legacy, react });

const base = loadLegacy();
const baseNoIcons = loadLegacy({ PICONS: {} });
/** A top-level const of the legacy scripts (not a property of the context). */
const legacyConst = (_ctx: Legacy, name: string): unknown => { throw new Error(`the legacy ${name} is gone: the golden holds it`); };
const withActions = loadLegacy({ openActionsRun: () => undefined });

// -- Commits --

const A = 'a'.repeat(40);
const B = 'b'.repeat(40);
const C = 'c'.repeat(40);
const D = 'd'.repeat(40);

function commit(extra: Record<string, unknown> = {}) {
  return { oid: A, short: 'aaaaaaa', headline: 'First', body: '', date: '2026-01-03T10:00:00Z', author: 'dev-one', avatar: 'https://avatars.example.com/u/1?v=4', url: 'https://github.com/acme/widgets/commit/aaaaaaa', checks: 'SUCCESS', ...extra };
}

const commitsEntries: Record<string, CommitsEntry | null> = {
  null: null,
  loading: { loading: true },
  'loading with list': { loading: true, list: [commit() as CommitsEntry['list'] extends (infer T)[] | undefined ? T : never] },
  error: { error: 'GitHub said <no> & "never"' },
  'error with list': { error: 'late', list: [commit()] },
  empty: { list: [] },
  one: { list: [commit()] },
  'two days': { list: [
    commit(),
    commit({ oid: B, short: 'bbbbbbb', headline: 'Second <x>', body: 'Because\nreasons', date: '2026-01-03T23:00:00Z', author: 'dev-two', avatar: null, url: '', checks: null }),
    commit({ oid: C, short: 'ccccccc', headline: 'Third', date: '2026-01-05T10:00:00Z', checks: 'FAILURE', url: 'http://git.example/c' }),
    commit({ oid: D, short: 'ddddddd', headline: 'Fourth', date: '2026-01-03T09:00:00Z', checks: 'PENDING', avatar: 'https://avatars.example.com/u/4' }),
  ] },
  truncated: { list: [commit()], truncated: true, totalCount: 300 },
  'check states': { list: ['SUCCESS', 'FAILURE', 'ERROR', 'PENDING', 'EXPECTED', 'NEUTRAL', null].map((checks, i) => commit({ oid: `${i}`.repeat(40), short: `s${i}`, headline: `h${i}`, checks })) },
  escaping: { list: [commit({ headline: '<script>alert("x")</script> & \'q\'', author: '<b>me</b>', short: '"><i>', oid: 'x"y<z>', body: '<img src=x onerror=1>\n  indented "quote"', avatar: 'https://a.example/p?x="1"&y=<2>', url: 'https://github.com/a?b="c"' })] },
  'bad dates': { list: [commit({ date: '' }), commit({ oid: B, date: 'garbage' }), commit({ oid: C, date: null }), commit({ oid: D, date: undefined })] },
  'avatar kinds': { list: [commit({ avatar: 'http://insecure.example/a.png', author: 'ünï' }), commit({ oid: B, avatar: 'javascript:alert(1)', author: '' }), commit({ oid: C, avatar: null, author: 'zed' })] },
  'relative times': { list: [
    ['2026-01-10T11:59:30Z', 'now'], ['2026-01-10T11:59:00Z', 'min'], ['2026-01-10T09:00:00Z', 'hours'], ['2026-01-05T12:00:00Z', 'days'],
    ['2025-10-10T12:00:00Z', 'months'], ['2023-01-10T12:00:00Z', 'years'], ['2026-01-11T12:00:00Z', 'future'], ['2026-01-10T11:00:00Z', 'hour'],
  ].map(([date, key], i) => commit({ oid: `${i}`.repeat(40), short: key, headline: key, date })) },
};
const openSets: Record<string, string[]> = { none: [], first: [A], second: [B], all: [A, B, C, D, 'x"y<z>'] };

for (const [name, entry] of Object.entries(commitsEntries)) {
  for (const [openName, open] of Object.entries(openSets)) {
    if (openName !== 'none' && !(entry && entry.list?.length)) continue;
    html(`commits ${name} / open ${openName}`,
      () => base.prdCommitsHtml!(entry, { d: { openCommits: new Set(open) }, now: NOW }),
      () => <Commits entry={entry} openCommits={new Set(open)} now={NOW} icons={ICONS} />);
  }
}

// -- Checks --

function check(extra: Partial<Check> = {}): Check {
  return { kind: 'run', id: 11, name: 'test', title: '', group: 'CI', runId: 1, event: 'pull_request', status: 'COMPLETED', conclusion: 'FAILURE', bucket: 'fail', startedAt: '2026-01-04T10:00:00Z', completedAt: '2026-01-04T10:03:12Z', url: 'https://github.com/acme/widgets/actions/runs/1/job/11', required: true, actions: true, ...extra };
}

const mixed: Check[] = [
  check(),
  check({ id: 12, name: 'lint', bucket: 'pass', conclusion: 'SUCCESS', required: false }),
  check({ id: 13, name: 'build', status: 'IN_PROGRESS', conclusion: null, bucket: 'pending', completedAt: null }),
  check({ kind: 'status', id: null, name: 'deploy/preview', group: '', runId: null, actions: false, bucket: 'pass', title: 'Deployed', url: 'https://preview.example/7' }),
];
const checksEntries: Record<string, ChecksEntry | null> = {
  null: null,
  loading: { loading: true },
  'loading with list': { loading: true, list: [check()], summary: { fail: 1 } },
  error: { error: 'No <gh> & "login"' },
  'error with list': { error: 'late', list: [check()], summary: { fail: 1 } },
  empty: { list: [], summary: {} },
  mixed: { list: mixed, summary: { pass: 2, fail: 1, pending: 1, skipped: 0, cancelled: 0 } },
  'no summary': { list: [check()] },
  'all buckets': { list: ['pass', 'fail', 'pending', 'skipped', 'cancelled', 'weird', ''].map((bucket, i) => check({ id: 100 + i, name: `b-${bucket}`, bucket, group: 'Buckets', runId: 5 })), summary: { pass: 1, fail: 1, pending: 1, skipped: 1, cancelled: 1 } },
  'two failing runs': { list: [check({ id: 1, runId: 9 }), check({ id: 2, runId: 9 }), check({ id: 3, runId: 10 }), check({ id: 4, runId: null }), check({ id: 5, group: 'Other', runId: 9 })], summary: { fail: 5 } },
  titles: { list: [check({ id: 1, title: 'A title <t>' }), check({ id: 2, title: '', event: 'push' }), check({ id: 3, title: null, event: null }), check({ id: 4, title: undefined, event: undefined })] },
  durations: { list: [
    check({ id: 1, completedAt: '2026-01-04T10:00:45Z' }), check({ id: 2, completedAt: '2026-01-04T11:02:00Z' }), check({ id: 3, startedAt: null }),
    check({ id: 4, completedAt: '2026-01-04T09:00:00Z' }), check({ id: 5, completedAt: '2026-01-04T10:01:00Z' }), check({ id: 6, completedAt: '2026-01-04T10:00:00Z' }),
  ] },
  'job kinds': { list: [
    check({ id: 1, actions: false }), check({ id: null, actions: true, name: 'no id' }), check({ id: 0, name: 'zero id' }), check({ id: 2, status: 'QUEUED' }),
    check({ id: 3, url: 'http://insecure.example/x' }), check({ id: 4, url: 'javascript:alert(1)' }), check({ id: 5, url: '' }), check({ id: 6, url: null }),
    check({ id: 7, runId: null }), check({ id: 'str-8', name: 'string id' }), check({ id: 9, required: false, bucket: 'pass' }),
  ] },
  escaping: { list: [check({ id: 'a"b', name: '<img src=x>', group: '"><script>', title: 'x & y', runId: 'r"1', url: 'https://x.example/?a="1"&b=<2>' })], summary: { fail: 1 } },
};
const logSets: Record<string, { open: (number | string)[]; logs: [number | string, JobLog][] }> = {
  closed: { open: [], logs: [[11, { text: 'ignored' }]] },
  'open, not read': { open: [11], logs: [] },
  'open, loading': { open: [11], logs: [[11, { loading: true }]] },
  'open, error': { open: [11], logs: [[11, { error: 'Log <gone>' }]] },
  'open, truncated': { open: [11], logs: [[11, { text: '<error> at line 3', truncated: true }]] },
  'open, marks': { open: [11, 12], logs: [[11, { text: '##[group]Run tests\nok <1>\n##[endgroup]\n##[error]Process failed <2>\n##[warning]slow\n##[notice]fyi\n##[command]npm test\n##[debug]noise\n\n  spaced  \n##[unknown]x\r\n##[group]' }], [12, { text: '' }]] },
  'open, string id': { open: ['str-8', 7], logs: [['str-8', { text: 'str log' }]] },
};

for (const [name, entry] of Object.entries(checksEntries)) {
  for (const canOpen of [false, true]) {
    html(`checks ${name} / actions ${canOpen}`,
      () => (canOpen ? withActions : base).prdChecksHtml!(entry, { d: { openLogs: new Set(), logs: new Map() } }),
      () => <Checks entry={entry} openLogs={new Set()} logs={new Map()} canOpenActions={canOpen} icons={ICONS} />);
  }
}
for (const [logName, logSet] of Object.entries(logSets)) {
  for (const key of ['mixed', 'job kinds', 'escaping']) {
    const entry = checksEntries[key]!;
    html(`checks ${key} / logs ${logName}`,
      () => withActions.prdChecksHtml!(entry, { d: { openLogs: new Set(logSet.open), logs: new Map(logSet.logs) } }),
      () => <Checks entry={entry} openLogs={new Set(logSet.open)} logs={new Map(logSet.logs)} canOpenActions icons={ICONS} />);
  }
}
html('checks all buckets / no icons',
  () => baseNoIcons.prdChecksHtml!(checksEntries['all buckets'], { d: { openLogs: new Set(), logs: new Map() } }),
  () => <Checks entry={checksEntries['all buckets']} openLogs={new Set()} logs={new Map()} canOpenActions={false} icons={{}} />);

for (const state of ['SUCCESS', 'FAILURE', 'ERROR', 'PENDING', 'EXPECTED', 'NEUTRAL', 'success', '', null, undefined]) {
  html(`check dot ${String(state)}`, () => base.prdCheckDot!(state), () => <CheckDot state={state} />);
}
for (const bucket of ['pass', 'fail', 'pending', 'skipped', 'cancelled', 'weird', 'x"y']) {
  html(`check icon ${bucket}`, () => base.prdCheckIcon!(bucket), () => <CheckIcon bucket={bucket} icons={ICONS} />);
}

// -- The log --

const LOG_TEXTS: Record<string, string | null | undefined> = {
  marks: '##[group]Run tests\nok <1>\n##[endgroup]\n##[error]Process failed <2>\n##[warning]slow\n##[debug]noise',
  all: '##[notice]n\n##[command]c\n##[error]e\n##[warning]w\n##[debug]d\n##[group]g & "h"\n##[endgroup]ignored',
  plain: 'one\ntwo\n\nthree  four',
  empty: '',
  null: null,
  undefined: undefined,
  crlf: 'a\r\n##[error]b\r\nc',
  'not at line start': ' ##[error]x\nfoo ##[group]y',
  nbsp: 'a b <&> "q" \'s\'',
};
for (const [name, text] of Object.entries(LOG_TEXTS)) {
  raw(`log html ${name}`, () => base.prdLogHtml!(text), () => logHtml(text));
  html(`log text ${name}`, () => `<pre class="pr-log">${String(base.prdLogHtml!(text))}</pre>`, () => <pre className="pr-log"><LogText text={text} /></pre>);
}

// -- Small helpers --

const WHEN: (string | null | undefined)[] = [undefined, null, '', 'garbage', '2026-01-10T11:59:50Z', '2026-01-10T11:00:00Z', '2026-01-09T12:00:00Z', '2025-06-01T00:00:00Z', '2020-01-01T00:00:00Z', '2026-02-01T00:00:00Z', 'a"b<c>'];
for (const iso of WHEN) html(`when ${String(iso)}`, () => base.prdWhen!(iso, NOW), () => <When iso={iso} now={NOW} />);

const DURATIONS: [string | null | undefined, string | null | undefined][] = [
  ['2026-01-01T00:00:00Z', '2026-01-01T00:00:45Z'], ['2026-01-01T00:00:00Z', '2026-01-01T01:02:00Z'], ['2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z'],
  ['2026-01-01T00:00:00Z', '2026-01-01T00:00:59.6Z'], ['2026-01-01T00:00:00Z', '2026-01-01T00:03:12Z'], ['2026-01-01T00:00:00Z', '2026-01-01T00:59:59Z'],
  ['2026-01-01T00:00:00Z', '2026-01-01T10:00:00Z'], [null, '2026-01-01T00:00:00Z'], ['2026-01-01T00:00:00Z', undefined], ['', ''], ['x', 'y'],
  ['2026-01-01T00:00:10Z', '2026-01-01T00:00:00Z'],
];
for (const [a, b] of DURATIONS) raw(`duration ${String(a)} -> ${String(b)}`, () => base.prdDuration!(a, b), () => duration(a, b));

for (const color of ['0e8a16', 'fbca04', 'not-a-colour', undefined, null, '', 'FFFFFF', '000000', 'd73a4a', '#d73a4a', 'abcde', 'ABCDEF', '8a8aa0']) {
  raw(`label style ${String(color)}`, () => base.prdLabelStyle!(color), () => labelStyle(color));
}

const SUMMARIES: Record<string, object> = {
  empty: {}, all: { fail: 1, pending: 2, cancelled: 3, skipped: 4, pass: 5 }, zeros: { fail: 0, pass: 0 },
  pass: { pass: 7 }, some: { fail: 2, pass: 1 }, pending: { pending: 1, skipped: 1 },
};
for (const [name, summary] of Object.entries(SUMMARIES)) raw(`summary ${name}`, () => base.prdChecksSummaryText!(summary), () => checksSummaryText(summary));

// -- GitHub's HTML --

const SAFE_INPUTS: [string, unknown, unknown][] = [
  ['plain', '<p>Hi</p>', ''], ['empty', '', ''], ['null', null, 'fallback <b>'], ['undefined', undefined, undefined],
  ['number', 0, 0], ['fallback only', '', '**hi** <script>'], ['script', '<p>x</p><script>alert(1)</script>', 'x'],
];
for (const [name, input, fallback] of SAFE_INPUTS) {
  json(`safe html fake purify ${name}`, () => {
    const l = fakePurify();
    const out = loadLegacy({ window: { api: {}, DOMPurify: l.purify } }).prSafeHtml!(input, fallback);
    return { out, calls: l.calls, hooks: l.hooks };
  }, () => {
    const l = fakePurify();
    const out = safeHtml(input, fallback, l.purify);
    return { out, calls: l.calls, hooks: l.hooks };
  });
  raw(`safe html no purify ${name}`, () => loadLegacy().prSafeHtml!(input, fallback), () => safeHtml(input, fallback, null));
}
json('safe html hook added once per purify', () => {
  const l = fakePurify();
  const ctx = loadLegacy({ window: { api: {}, DOMPurify: l.purify } });
  ctx.prSafeHtml!('a'); ctx.prSafeHtml!('b'); ctx.prSafeHtml!('c');
  return l.hooks;
}, () => {
  const l = fakePurify();
  safeHtml('a', '', l.purify); safeHtml('b', '', l.purify); safeHtml('c', '', l.purify);
  return l.hooks;
});
json('safe html purify without sanitize', () => loadLegacy({ window: { api: {}, DOMPurify: {} } }).prSafeHtml!('<b>x</b>', 'fb'), () => safeHtml('<b>x</b>', 'fb', {} as PurifyLike));
json('purify options', () => optionsText(legacyConst(loadLegacy(), 'PR_PURIFY_OPTIONS') as typeof PR_PURIFY_OPTIONS), () => optionsText(PR_PURIFY_OPTIONS));
json('safe uri pattern', () => {
  const re = legacyConst(loadLegacy(), 'PR_SAFE_URI') as RegExp;
  return { source: re.source, flags: re.flags, ...Object.fromEntries(URI_SAMPLES.map(s => [s, re.test(s)])) };
}, () => ({ source: PR_SAFE_URI.source, flags: PR_SAFE_URI.flags, ...Object.fromEntries(URI_SAMPLES.map(s => [s, PR_SAFE_URI.test(s)])) }));

const URI_SAMPLES = ['https://github.com/x', 'http://x', 'mailto:dev@example.com', 'checkbox', 'auto', '#footnote-1', '/acme/widgets/pull/7', 'javascript:alert(1)', 'JavaScript:alert(1)', 'data:text/html,x', 'file:///etc/passwd', 'vbscript:x', 'chrome-extension://x', '', 'a:b', 'ftp://x'];

const NASTY: string[] = [
  '<p>Looks <strong>good</strong> <a href="https://github.com/acme/widgets" target="_blank">link</a></p>',
  '<a href="javascript:alert(1)">x</a><a href="data:text/html,x">d</a><a href="mailto:a@b.c">m</a><a href="/relative">r</a>',
  '<img src="https://camo.example/x.png" onerror="alert(1)" style="width:1px"><img src="javascript:alert(1)">',
  '<ul class="contains-task-list"><li class="task-list-item"><input type="checkbox" class="task-list-item-checkbox" checked> done</li></ul>',
  '<form action="/x"><input name="a"><button>go</button><textarea>t</textarea><select><option>1</option></select></form>',
  '<iframe src="https://x.example"></iframe><object data="x"></object><embed src="x"><link rel="stylesheet" href="x"><meta http-equiv="refresh" content="0"><base href="https://evil.example/">',
  '<style>p{color:red}</style><p style="color:red" srcdoc="x" formaction="y">styled</p>',
  '<script>alert(1)</script><svg onload="alert(1)"><circle/></svg><math><mi>x</mi></math>',
  '<pre><code class="language-js">const a = 1 &lt; 2;</code></pre><table><tr><td>cell</td></tr></table><details><summary>s</summary>d</details>',
  '<p>emoji <g-emoji class="g-emoji" alias="+1">👍</g-emoji> <a class="user-mention" href="https://github.com/dev">@dev</a></p>',
];
NASTY.forEach((input, i) => {
  raw(`safe html real purify ${i}`, () => loadLegacy({ window: { api: {}, DOMPurify: realPurify() } }).prSafeHtml!(input), () => safeHtml(input, '', realPurify()));
});
raw('safe html real purify, one instance twice', () => {
  const ctx = loadLegacy({ window: { api: {}, DOMPurify: realPurify() } });
  return `${String(ctx.prSafeHtml!(NASTY[0]))}|${String(ctx.prSafeHtml!(NASTY[0]))}`;
}, () => {
  const purify = realPurify();
  return `${safeHtml(NASTY[0], '', purify)}|${safeHtml(NASTY[0], '', purify)}`;
});

// -- The editor --

const BUTTONS: Record<string, EditorButton[]> = {
  none: [],
  one: [{ act: 'comment', label: 'Comment', primary: true }],
  two: [{ act: 'close', label: 'Close with comment' }, { act: 'comment', label: 'Comment', primary: true }],
  danger: [{ act: 'delete', label: 'Delete <it>', danger: true }, { act: 'save', label: 'Save', primary: true, danger: true }],
  escaping: [{ act: 'a"b', label: '"x" & <y>' }],
};
interface EditorArgs { key: string; text?: string; placeholder?: string; cancel?: boolean; hint?: string }
const EDITORS: Record<string, [EditorArgs, string]> = {
  'default': [{ key: 'new' }, 'one'],
  'with text and cancel': [{ key: 'edit:IC_1', text: 'a </textarea><b>', cancel: true }, 'two'],
  'no buttons': [{ key: 'k' }, 'none'],
  'cancel only': [{ key: 'k', cancel: true }, 'none'],
  'danger': [{ key: 'del', placeholder: 'Why?', hint: 'Be <kind>.' }, 'danger'],
  'escaping': [{ key: 'k"<&>', text: 'a "b" & \'c\' <d>\n\nline 3', placeholder: 'say "x" & <y>', hint: '& "hint"' }, 'escaping'],
  // A text that starts with a newline is left out: the legacy markup loses that newline (the HTML parser
  // drops the first newline of a textarea), the React component keeps it, as the draft was typed.
  'multiline text': [{ key: 'ml', text: 'starts with a line\n\n  and indents\n' }, 'one'],
  'empty strings': [{ key: 'e', text: '', placeholder: '', hint: '' }, 'one'],
};
for (const [name, [args, buttons]] of Object.entries(EDITORS)) {
  html(`editor ${name}`,
    () => base.prEditorHtml!({ ...args, buttons: BUTTONS[buttons] }),
    () => <PrEditor editorKey={args.key} text={args.text} placeholder={args.placeholder} cancel={args.cancel} hint={args.hint} buttons={BUTTONS[buttons]} />);
}

const QUOTES: (string | null | undefined)[] = ['first\n\nsecond\r\n', '', null, undefined, 'one line', '\n\n lead', 'trail  \n\n\n', 'a\r\n\r\nb', '> already\nquoted', '  '];
QUOTES.forEach((body, i) => raw(`quote text ${i}`, () => base.prQuoteText!(body), () => quoteText(body)));

// ---- What is compared ----

const parseDoc = jsdomWindow().document as unknown as { createElement(tag: string): { innerHTML: string; content: { querySelectorAll(sel: string): { textContent: string | null }[] } } };

/** The text of every <pre>, exactly: the normalization folds whitespace. */
function preTexts(markup: string): string[] {
  const template = parseDoc.createElement('template');
  template.innerHTML = markup;
  return Array.from(template.content.querySelectorAll('pre')).map(pre => pre.textContent ?? '');
}

function shape(kind: Kind, value: unknown): Record<string, unknown> {
  if (kind === 'html') {
    const markup = String(value);
    const pre = preTexts(markup);
    return { normalizedHtml: golden.normalizeHtml(markup), ...(pre.length ? { pre } : {}) };
  }
  if (kind === 'raw') return { html: String(value) };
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

test('commits, checks and GitHub text: the React components match the golden', { skip, timeout: 120_000 }, () => {
  // The goldens were captured with git-graph-render.js loaded: the page's relative time.
  const page = window as unknown as { gitGraphFormatRelative?: typeof formatRelative };
  page.gitGraphFormatRelative = formatRelative;
  try {
    golden.matchGolden('commits-checks', { cases: collect('react') }, { dir: GOLDENS });
  } finally {
    delete page.gitGraphFormatRelative;
  }
});
