// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The commits, checks and logs of commits-checks.golden.test.tsx.
import type { Check, ChecksEntry, CommitsEntry, JobLog } from './commits-checks-helpers';
import { unchecked } from '../../../../testing/stand-in';

const A = 'a'.repeat(40);
const B = 'b'.repeat(40);
const C = 'c'.repeat(40);
const D = 'd'.repeat(40);

function commit(extra: Record<string, unknown> = {}) {
  return { oid: A, short: 'aaaaaaa', headline: 'First', body: '', date: '2026-01-03T10:00:00Z', author: 'dev-one', avatar: 'https://avatars.example.com/u/1?v=4', url: 'https://github.com/acme/widgets/commit/aaaaaaa', checks: 'SUCCESS', ...extra };
}

export const commitsEntries: Record<string, CommitsEntry | null> = {
  null: null,
  loading: { loading: true },
  'loading with list': { loading: true, list: [unchecked<CommitsEntry['list'] extends (infer T)[] | undefined ? T : never>(commit())] },
  error: { error: 'GitHub said <no> & "never"' },
  'error with list': { error: 'late', list: [commit()] },
  empty: { list: [] },
  one: { list: [commit()] },
  'two days': {
    list: [
      commit(),
      commit({ oid: B, short: 'bbbbbbb', headline: 'Second <x>', body: 'Because\nreasons', date: '2026-01-03T23:00:00Z', author: 'dev-two', avatar: null, url: '', checks: null }),
      commit({ oid: C, short: 'ccccccc', headline: 'Third', date: '2026-01-05T10:00:00Z', checks: 'FAILURE', url: 'http://git.example/c' }),
      commit({ oid: D, short: 'ddddddd', headline: 'Fourth', date: '2026-01-03T09:00:00Z', checks: 'PENDING', avatar: 'https://avatars.example.com/u/4' }),
    ],
  },
  truncated: { list: [commit()], truncated: true, totalCount: 300 },
  'check states': { list: ['SUCCESS', 'FAILURE', 'ERROR', 'PENDING', 'EXPECTED', 'NEUTRAL', null].map((checks, i) => commit({ oid: `${i}`.repeat(40), short: `s${i}`, headline: `h${i}`, checks })) },
  escaping: { list: [commit({ headline: '<script>alert("x")</script> & \'q\'', author: '<b>me</b>', short: '"><i>', oid: 'x"y<z>', body: '<img src=x onerror=1>\n  indented "quote"', avatar: 'https://a.example/p?x="1"&y=<2>', url: 'https://github.com/a?b="c"' })] },
  'bad dates': { list: [commit({ date: '' }), commit({ oid: B, date: 'garbage' }), commit({ oid: C, date: null }), commit({ oid: D, date: undefined })] },
  'avatar kinds': { list: [commit({ avatar: 'http://insecure.example/a.png', author: 'ünï' }), commit({ oid: B, avatar: 'javascript:alert(1)', author: '' }), commit({ oid: C, avatar: null, author: 'zed' })] },
  'relative times': {
    list: [
      ['2026-01-10T11:59:30Z', 'now'],
      ['2026-01-10T11:59:00Z', 'min'],
      ['2026-01-10T09:00:00Z', 'hours'],
      ['2026-01-05T12:00:00Z', 'days'],
      ['2025-10-10T12:00:00Z', 'months'],
      ['2023-01-10T12:00:00Z', 'years'],
      ['2026-01-11T12:00:00Z', 'future'],
      ['2026-01-10T11:00:00Z', 'hour'],
    ].map(([date, key], i) => commit({ oid: `${i}`.repeat(40), short: key, headline: key, date })),
  },
};
export const openSets: Record<string, string[]> = { none: [], first: [A], second: [B], all: [A, B, C, D, 'x"y<z>'] };

function check(extra: Partial<Check> = {}): Check {
  return {
    kind: 'run',
    id: 11,
    name: 'test',
    title: '',
    group: 'CI',
    runId: 1,
    event: 'pull_request',
    status: 'COMPLETED',
    conclusion: 'FAILURE',
    bucket: 'fail',
    startedAt: '2026-01-04T10:00:00Z',
    completedAt: '2026-01-04T10:03:12Z',
    url: 'https://github.com/acme/widgets/actions/runs/1/job/11',
    required: true,
    actions: true,
    ...extra,
  };
}

/** A check with neither a title nor an event. */
function untitled(id: number): Check {
  const made = check({ id });
  delete made.title;
  delete made.event;
  return made;
}

const mixed: Check[] = [
  check(),
  check({ id: 12, name: 'lint', bucket: 'pass', conclusion: 'SUCCESS', required: false }),
  check({ id: 13, name: 'build', status: 'IN_PROGRESS', conclusion: null, bucket: 'pending', completedAt: null }),
  check({ kind: 'status', id: null, name: 'deploy/preview', group: '', runId: null, actions: false, bucket: 'pass', title: 'Deployed', url: 'https://preview.example/7' }),
];
export const checksEntries: Record<string, ChecksEntry | null> = {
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
  titles: { list: [check({ id: 1, title: 'A title <t>' }), check({ id: 2, title: '', event: 'push' }), check({ id: 3, title: null, event: null }), untitled(4)] },
  durations: {
    list: [
      check({ id: 1, completedAt: '2026-01-04T10:00:45Z' }),
      check({ id: 2, completedAt: '2026-01-04T11:02:00Z' }),
      check({ id: 3, startedAt: null }),
      check({ id: 4, completedAt: '2026-01-04T09:00:00Z' }),
      check({ id: 5, completedAt: '2026-01-04T10:01:00Z' }),
      check({ id: 6, completedAt: '2026-01-04T10:00:00Z' }),
    ],
  },
  'job kinds': {
    list: [
      check({ id: 1, actions: false }),
      check({ id: null, actions: true, name: 'no id' }),
      check({ id: 0, name: 'zero id' }),
      check({ id: 2, status: 'QUEUED' }),
      check({ id: 3, url: 'http://insecure.example/x' }),
      check({ id: 4, url: 'javascript:alert(1)' }),
      check({ id: 5, url: '' }),
      check({ id: 6, url: null }),
      check({ id: 7, runId: null }),
      check({ id: 'str-8', name: 'string id' }),
      check({ id: 9, required: false, bucket: 'pass' }),
    ],
  },
  escaping: { list: [check({ id: 'a"b', name: '<img src=x>', group: '"><script>', title: 'x & y', runId: 'r"1', url: 'https://x.example/?a="1"&b=<2>' })], summary: { fail: 1 } },
};
export const logSets: Record<string, { open: (number | string)[]; logs: [number | string, JobLog][] }> = {
  closed: { open: [], logs: [[11, { text: 'ignored' }]] },
  'open, not read': { open: [11], logs: [] },
  'open, loading': { open: [11], logs: [[11, { loading: true }]] },
  'open, error': { open: [11], logs: [[11, { error: 'Log <gone>' }]] },
  'open, truncated': { open: [11], logs: [[11, { text: '<error> at line 3', truncated: true }]] },
  'open, marks': {
    open: [11, 12],
    logs: [
      [11, { text: '##[group]Run tests\nok <1>\n##[endgroup]\n##[error]Process failed <2>\n##[warning]slow\n##[notice]fyi\n##[command]npm test\n##[debug]noise\n\n  spaced  \n##[unknown]x\r\n##[group]' }],
      [12, { text: '' }],
    ],
  },
  'open, string id': { open: ['str-8', 7], logs: [['str-8', { text: 'str log' }]] },
};

export const LOG_TEXTS: Record<string, string | null | undefined> = {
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
