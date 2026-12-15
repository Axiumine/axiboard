// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The small pieces the detail view draws with (commits-checks-helpers.ts): escaping, relative times, durations, label colours,
// the checks' roll-up, a day's heading and a job's log.
import { describe, expect, test } from 'vitest';
import {
  attr, checkDotKind, checkIconName, checkWord, checksSummaryText, day, duration, escapeHtml, formatRelative, labelStyle, labelStyleVars,
  logHtml, relative,
} from './commits-checks-helpers';
import { pageHas } from './page-has';

describe('escaping', () => {
  test('escapeHtml escapes markup and non-breaking spaces, and treats nothing as empty; attr also escapes quotes', () => {
    expect(escapeHtml('<a href="x">&</a> b')).toBe('&lt;a href="x"&gt;&amp;&lt;/a&gt; b');
    expect(escapeHtml('a\u00a0b')).toBe('a&nbsp;b');
    expect(escapeHtml(null)).toBe('');
    expect(escapeHtml(undefined)).toBe('');
    expect(escapeHtml(3)).toBe('3');
    expect(attr('<a title="x" data=\'y\'>&</a>')).toBe('&lt;a title=&quot;x&quot; data=&#39;y&#39;&gt;&amp;&lt;/a&gt;');
    expect(attr(null)).toBe('');
    expect(attr(undefined)).toBe('');
    expect(attr(0)).toBe('0');
  });
});

describe('relative times', () => {
  const now = new Date(Date.UTC(2026, 5, 15, 12, 0, 0));
  const ago = (ms: number): Date => new Date(now.getTime() - ms);
  const MIN = 60_000;
  const HOUR = 60 * MIN;
  const DAY = 24 * HOUR;

  test('each size of distance, past and future, singular and plural', () => {
    expect(formatRelative(ago(10_000), now)).toBe('just now');
    expect(formatRelative(ago(MIN), now)).toBe('1 minute ago');
    expect(formatRelative(ago(5 * MIN), now)).toBe('5 minutes ago');
    expect(formatRelative(ago(HOUR), now)).toBe('1 hour ago');
    expect(formatRelative(ago(5 * HOUR), now)).toBe('5 hours ago');
    expect(formatRelative(ago(DAY), now)).toBe('1 day ago');
    expect(formatRelative(ago(10 * DAY), now)).toBe('10 days ago');
    expect(formatRelative(ago(30 * DAY), now)).toBe('1 month ago');
    expect(formatRelative(ago(90 * DAY), now)).toBe('3 months ago');
    expect(formatRelative(ago(400 * DAY), now)).toBe('1 year ago');
    expect(formatRelative(ago(800 * DAY), now)).toBe('2 years ago');
    expect(formatRelative(ago(-5 * MIN), now)).toBe('5 minutes from now');
  });

  test('a date as text, a missing or bad one, and the page without relative times', () => {
    expect(relative(ago(5 * MIN).toISOString(), now)).toBe('5 minutes ago');
    expect(relative(null, now)).toBe('');
    expect(relative(undefined, now)).toBe('');
    expect(relative('not a date', now)).toBe('');
    pageHas.relativeTimes = false;
    try {
      expect(relative('2026-03-04T05:06:07Z', now)).toBe('2026-03-04');
    } finally {
      pageHas.relativeTimes = true;
    }
    expect(relative('2026-06-15T11:00:00Z')).toMatch(/ago$/);
  });
});

describe('durations', () => {
  test('seconds, minutes and hours', () => {
    expect(duration('2026-01-01T00:00:00Z', '2026-01-01T00:00:45Z')).toBe('45s');
    expect(duration('2026-01-01T00:00:00Z', '2026-01-01T00:03:12Z')).toBe('3m 12s');
    expect(duration('2026-01-01T00:00:00Z', '2026-01-01T01:02:30Z')).toBe('1h 2m');
  });

  test('a missing start or end, or an end before the start, is nothing', () => {
    expect(duration(null, '2026-01-01T00:00:45Z')).toBe('');
    expect(duration('2026-01-01T00:00:00Z', undefined)).toBe('');
    expect(duration('bad', 'worse')).toBe('');
    expect(duration('2026-01-02T00:00:00Z', '2026-01-01T00:00:00Z')).toBe('');
  });
});

describe('label colours', () => {
  test('a dark colour gets a lighter text, a light one a barely lighter one', () => {
    expect(labelStyleVars('000000')).toEqual([
      ['--label-bg', 'rgba(0,0,0,0.18)'], ['--label-border', 'rgba(0,0,0,0.45)'], ['--label-text', 'rgb(128,128,128)'],
    ]);
    expect(labelStyleVars('ffffff')[2]).toEqual(['--label-text', 'rgb(255,255,255)']);
    expect(labelStyle('ff0000')).toBe('--label-bg:rgba(255,0,0,0.18);--label-border:rgba(255,0,0,0.45);--label-text:rgb(255,128,128)');
  });

  test('a colour that is not six hex digits is the grey', () => {
    expect(labelStyleVars('red')).toEqual(labelStyleVars('8a8aa0'));
    expect(labelStyleVars(null)).toEqual(labelStyleVars('8a8aa0'));
    expect(labelStyleVars(undefined)).toEqual(labelStyleVars('8a8aa0'));
  });
});

describe('checks', () => {
  test('the roll-up names each kind that is there, in order', () => {
    expect(checksSummaryText({ fail: 1, pending: 2, cancelled: 3, skipped: 4, pass: 5 })).toBe('1 failing, 2 in progress, 3 cancelled, 4 skipped, 5 successful');
    expect(checksSummaryText({ pass: 2 })).toBe('2 successful');
    expect(checksSummaryText({})).toBe('');
  });

  test('a bucket has a word and an icon, an unknown one a blank word and the clock', () => {
    expect(checkWord('pass')).toBe('Successful');
    expect(checkWord('cancelled')).toBe('Cancelled');
    expect(checkWord('toString')).toBe('');
    expect(checkIconName('pass')).toBe('check');
    expect(checkIconName('skipped')).toBe('chevronRight');
    expect(checkIconName('mystery')).toBe('clock');
    expect(checkIconName('constructor')).toBe('clock');
  });

  test('a state of a commit has a dot or none', () => {
    expect(checkDotKind('SUCCESS')).toBe('ok');
    expect(checkDotKind('FAILURE')).toBe('fail');
    expect(checkDotKind('ERROR')).toBe('fail');
    expect(checkDotKind('PENDING')).toBe('wait');
    expect(checkDotKind('EXPECTED')).toBe('wait');
    expect(checkDotKind('NEUTRAL')).toBeNull();
    expect(checkDotKind(null)).toBeNull();
    expect(checkDotKind(undefined)).toBeNull();
  });
});

describe('days and logs', () => {
  test('a day heading, or Unknown date', () => {
    expect(day('2026-03-04T05:06:07Z')).toBe('4 Mar 2026');
    expect(day('nope')).toBe('Unknown date');
    expect(day(null)).toBe('Unknown date');
    expect(day(undefined)).toBe('Unknown date');
  });

  test('a log marks groups, errors, warnings and commands, drops end marks and escapes the rest', () => {
    const html = logHtml([
      '##[group]Run <tests>', 'plain & text', '##[endgroup]', '##[error]boom', '##[warning]careful', '##[notice]fyi', '##[command]npm test', '##[debug]hidden detail',
    ].join('\n'));
    expect(html.split('\n')).toEqual([
      '<span class="pr-log-group">▸ Run &lt;tests&gt;</span>',
      'plain &amp; text',
      '<span class="pr-log-error">boom</span>',
      '<span class="pr-log-warning">careful</span>',
      '<span class="pr-log-command">fyi</span>',
      '<span class="pr-log-command">npm test</span>',
      'hidden detail',
    ]);
    expect(logHtml(null)).toBe('');
    expect(logHtml(undefined)).toBe('');
  });
});
