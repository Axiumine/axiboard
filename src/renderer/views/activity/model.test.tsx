// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Activity tab's plain modules: its api helpers, periods, formats, filters and the history request.
import { afterEach, describe, expect, test } from 'vitest';
import { makeOverview, makeSignal, ALL_ON } from './activity.scenarios';
import { NOT_HERE, activityApi, answerError, errorText } from './api';
import { NO_FILTER, filterOfSignal, isFiltering, searchOf } from './filter';
import { STATE_MARKS, formatClock, formatDay, formatWhen, totalsText } from './format';
import { HISTORY_PERIODS, rangeReversed, requestOf, sectionsOf, unavailable } from './history-request';
import type { HistoryChoice } from './history-request';
import { PERIODS, dayEnd, dayStart, sinceOf } from './period';
import { HISTORY_SECTIONS } from '../../../../shared/src/activity-text';

afterEach(() => { delete (window as unknown as { api?: unknown }).api; });

describe('api', () => {
  test('the part of window.api that is there', () => {
    expect(activityApi()).toBeUndefined();
    const api = { getActivity: () => undefined };
    (window as unknown as { api: unknown }).api = api;
    expect(activityApi()).toBe(api);
    expect(NOT_HERE).toMatch(/not available/);
  });

  test('the text of what was thrown', () => {
    expect(errorText(new Error('boom'))).toBe('boom');
    expect(errorText('plain')).toBe('plain');
  });

  test('an answer that is an error says so; any other is none', () => {
    expect(answerError(undefined)).toBe('The activity did not answer.');
    expect(answerError(null)).toBe('The activity did not answer.');
    expect(answerError({ error: 'No such project.' })).toBe('No such project.');
    expect(answerError({ actions: [] })).toBeNull();
    expect(answerError('text')).toBeNull();
  });
});

describe('periods', () => {
  const now = new Date('2026-12-20T12:00:00.000Z');

  test('a period starts so many days back, and "All" does not start', () => {
    expect(sinceOf('week', now)).toBe('2026-12-13T12:00:00.000Z');
    expect(sinceOf('month', now)).toBe('2026-11-20T12:00:00.000Z');
    expect(sinceOf('all', now)).toBeUndefined();
    expect(sinceOf('month')).toMatch(/^\d{4}-\d\d-\d\dT/);
    expect(sinceOf('nothing' as never, now)).toBeUndefined();
    expect(PERIODS.map(one => one.label)).toEqual(['Last 7 days', 'Last 30 days', 'All']);
  });

  test('a day is the local midnight before it, and the next one after it', () => {
    expect(dayStart('2026-12-18')).toBe(new Date(2026, 11, 18).toISOString());
    expect(dayEnd('2026-12-18')).toBe(new Date(2026, 11, 19).toISOString());
    expect(dayEnd('2026-12-31')).toBe(new Date(2027, 0, 1).toISOString());
    expect(dayStart('')).toBeUndefined();
    expect(dayEnd('no day')).toBeUndefined();
  });
});

describe('formats', () => {
  test('a time is written in local time, a time that is not one as it is', () => {
    expect(formatWhen('2026-12-18T14:32:07.000Z')).toBe('Dec 18, 14:32');
    expect(formatWhen('yesterday')).toBe('yesterday');
    expect(formatClock('2026-12-18T14:32:07.000Z')).toBe('14:32:07');
    expect(formatClock('')).toBe('');
    expect(formatDay('2026-12-15')).toBe('Dec 15');
  });

  test('how an action ended', () => {
    expect(Object.keys(STATE_MARKS)).toEqual(['ok', 'error', 'stopped', 'open']);
    expect(STATE_MARKS.error.label).toBe('Failed');
  });

  test('the totals line has tokens and cost only for a project that shows them', () => {
    expect(totalsText(makeOverview())).toBe('2 sessions · 20 actions · 3 errors · 1 subagent · 572 k tokens · $1.50');
    const plain = makeOverview({ totals: { sessions: 1, actions: 1, errors: 0, agents: 0 }, settings: { ...ALL_ON, cost: false } });
    expect(totalsText(plain)).toBe('1 session · 1 action · 0 errors');
    expect(totalsText(makeOverview({ usage: [], totals: { sessions: 1, actions: 1, errors: 0, agents: 0 } }))).toBe('1 session · 1 action · 0 errors');
  });
});

describe('the filter', () => {
  test('it asks for what is set, within a scope', () => {
    expect(searchOf(NO_FILTER)).toEqual({});
    expect(searchOf({ text: '  npm  ', tool: 'Bash', onlyErrors: true }, { since: '2026-12-01T00:00:00.000Z' })).toEqual({ text: 'npm', tool: 'Bash', state: 'error', since: '2026-12-01T00:00:00.000Z' });
    expect(searchOf({ ...NO_FILTER, text: ' ' }, { sessionId: 's1' })).toEqual({ sessionId: 's1' });
  });

  test('it is filtering when anything is set', () => {
    expect(isFiltering(NO_FILTER)).toBe(false);
    expect(isFiltering({ ...NO_FILTER, text: ' ' })).toBe(false);
    expect(isFiltering({ ...NO_FILTER, text: 'a' })).toBe(true);
    expect(isFiltering({ ...NO_FILTER, tool: 'Bash' })).toBe(true);
    expect(isFiltering({ ...NO_FILTER, onlyErrors: true })).toBe(true);
  });

  test('a signal is asked as its words, or its tool and its errors', () => {
    expect(filterOfSignal(makeSignal())).toEqual({ ...NO_FILTER, text: 'npm run build' });
    expect(filterOfSignal(makeSignal({ kind: 'throwaway-script', subject: 'python' }))).toEqual({ ...NO_FILTER, text: 'python' });
    expect(filterOfSignal(makeSignal({ kind: 'retried', subject: 'make' }))).toEqual({ ...NO_FILTER, text: 'make', onlyErrors: true });
    expect(filterOfSignal(makeSignal({ kind: 'failing-tool', subject: 'Edit' }))).toEqual({ ...NO_FILTER, tool: 'Edit', onlyErrors: true });
    expect(filterOfSignal(makeSignal({ kind: 'reread-file', subject: 'src/a.ts' }))).toEqual({ ...NO_FILTER, text: 'src/a.ts', tool: 'Read' });
  });
});

describe('the history request', () => {
  const all = new Set(HISTORY_SECTIONS.map(one => one.id));
  const choice = (patch: Partial<HistoryChoice> = {}): HistoryChoice => ({ ticked: all, period: 'all', from: '', to: '', ...patch });

  test('a section needs the index, and the use it names, except the brief and the legend', () => {
    expect(unavailable('summary', null)).toBeNull();
    expect(unavailable('summary', ALL_ON)).toBeNull();
    expect(unavailable('summary', { ...ALL_ON, index: false })).toMatch(/index of the actions/);
    expect(unavailable('prd', { ...ALL_ON, index: false })).toBeNull();
    expect(unavailable('legend', { ...ALL_ON, index: false })).toBeNull();
    expect(unavailable('signals', { ...ALL_ON, review: false })).toBe('Needs "Review of the harness", which is off.');
    expect(unavailable('reviews', ALL_ON)).toBeNull();
    expect(unavailable('nothing' as never, ALL_ON)).toBeNull();
  });

  test('the sections written are the ticked ones that can be had, in the order of the history', () => {
    expect(sectionsOf(choice(), ALL_ON)).toEqual(HISTORY_SECTIONS.map(one => one.id));
    expect(sectionsOf(choice({ ticked: new Set(['legend', 'prd', 'signals']) }), { ...ALL_ON, review: false })).toEqual(['prd', 'legend']);
    expect(sectionsOf(choice(), { ...ALL_ON, index: false })).toEqual(['prd', 'legend']);
    expect(sectionsOf(choice({ ticked: new Set() }), null)).toEqual([]);
  });

  test('the period makes the start and the end', () => {
    const ticked = new Set<'prd'>(['prd']);
    expect(requestOf(choice({ ticked }), null)).toEqual({ sections: ['prd'] });
    expect(requestOf(choice({ ticked, period: 'week' }), null).since).toMatch(/^\d{4}-/);
    expect(requestOf(choice({ ticked, period: 'range', from: '2026-12-01', to: '2026-12-10' }), null)).toEqual({
      sections: ['prd'], since: new Date(2026, 11, 1).toISOString(), until: new Date(2026, 11, 11).toISOString(),
    });
    expect(requestOf(choice({ ticked, period: 'range', from: '', to: '2026-12-10' }), null)).toEqual({ sections: ['prd'], until: new Date(2026, 11, 11).toISOString() });
    expect(requestOf(choice({ ticked, period: 'range', from: '2026-12-01', to: '' }), null)).toEqual({ sections: ['prd'], since: new Date(2026, 11, 1).toISOString() });
    expect(HISTORY_PERIODS.map(one => one.period)).toEqual(['all', 'week', 'month', 'range']);
  });

  test('days the wrong way round', () => {
    expect(rangeReversed('2026-12-10', '2026-12-01')).toBe(true);
    expect(rangeReversed('2026-12-01', '2026-12-10')).toBe(false);
    expect(rangeReversed('2026-12-01', '2026-12-01')).toBe(false);
    expect(rangeReversed('', '2026-12-01')).toBe(false);
    expect(rangeReversed('2026-12-01', '')).toBe(false);
  });
});
