// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Pending jobs page's data: reasons, the columns and the kept choice, the time a job has waited.
import { afterEach, describe, expect, test, vi } from 'vitest';
import { COLUMNS, COLUMNS_STORAGE_KEY, DEFAULT_COLUMNS, REASONS, cleanColumns, gridTemplate, loadColumns, reasonInfo, saveColumns, toggleColumn, waitedFor } from './pending-model';

afterEach(() => {
  window.localStorage.clear();
  vi.restoreAllMocks();
});

describe('the reasons', () => {
  test('each reason main gives has its words, and only the two no runner can serve will not start by themselves', () => {
    expect(Object.keys(REASONS).sort((a, b) => a.localeCompare(b))).toEqual(['concurrency', 'github_hosted', 'idle_runner_available', 'no_jobs', 'no_runner', 'runners_busy', 'runners_offline', 'unknown', 'waiting_approval']);
    expect(reasonInfo('runners_busy').text).toBe('Runners busy');
    expect(
      Object.keys(REASONS)
        .filter((k) => reasonInfo(k).stuck)
        .sort((a, b) => a.localeCompare(b)),
    ).toEqual(['no_runner', 'runners_offline']);
  });

  test('a reason from a newer version shows as its own key', () => {
    expect(reasonInfo('quota')).toEqual({ text: 'quota', bucket: 'neutral', hint: '', stuck: false });
  });
});

describe('the columns', () => {
  test("Axirunners' columns are shown at first, in its order, and the extra ones wait to be asked for", () => {
    expect(DEFAULT_COLUMNS).toEqual(['waiting', 'reason', 'workflow', 'job', 'branch', 'event', 'actor', 'labels', 'link']);
    expect(COLUMNS.filter((c) => !c.shown).map((c) => c.key)).toEqual(['state', 'title', 'repository', 'owner']);
  });

  test("a list of keys comes to the known columns, once each, in the table's order", () => {
    expect(cleanColumns(['link', 'job', 'job', 'nope', 7, null, 'waiting'])).toEqual(['waiting', 'job', 'link']);
    expect(cleanColumns([])).toEqual([]);
  });

  test('a column is shown or hidden, and the last one shown stays', () => {
    expect(toggleColumn(['waiting', 'job'], 'job')).toEqual(['waiting']);
    expect(toggleColumn(['waiting'], 'link')).toEqual(['waiting', 'link']);
    expect(toggleColumn(['link', 'waiting'], 'job')).toEqual(['waiting', 'job', 'link']);
    expect(toggleColumn(['job'], 'job')).toEqual(['job']);
  });

  test("the grid has one track for each column shown, in the table's order", () => {
    expect(gridTemplate(['link', 'waiting'])).toBe('84px 64px');
    expect(gridTemplate([])).toBe('');
  });
});

describe('the choice kept between visits', () => {
  test('there is none at first: the defaults', () => {
    expect(loadColumns()).toEqual([...DEFAULT_COLUMNS]);
  });

  test('what was saved comes back, cleaned', () => {
    saveColumns(['job', 'waiting']);
    expect(window.localStorage.getItem(COLUMNS_STORAGE_KEY)).toBe('["job","waiting"]');
    expect(loadColumns()).toEqual(['waiting', 'job']);
    window.localStorage.setItem(COLUMNS_STORAGE_KEY, '["owner","gone"]');
    expect(loadColumns()).toEqual(['owner']);
  });

  test.each(['not json', '{"a":1}', '[]', '["gone"]', 'null'])('a stored %s gives the defaults', (stored) => {
    window.localStorage.setItem(COLUMNS_STORAGE_KEY, stored);
    expect(loadColumns()).toEqual([...DEFAULT_COLUMNS]);
  });

  test('storage that cannot be used gives the defaults and loses the choice without a word', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('denied');
    });
    expect(loadColumns()).toEqual([...DEFAULT_COLUMNS]);
    expect(() => saveColumns(['job'])).not.toThrow();
  });
});

describe('how long a job has waited', () => {
  const at = (iso: string) => Date.parse(iso);
  test.each([
    ['2026-01-01T10:00:00Z', '2026-01-01T10:00:00Z', '0s'],
    ['2026-01-01T10:00:00Z', '2026-01-01T10:00:59Z', '59s'],
    ['2026-01-01T10:00:00Z', '2026-01-01T10:01:00Z', '1m'],
    ['2026-01-01T10:00:00Z', '2026-01-01T10:59:59Z', '59m'],
    ['2026-01-01T10:00:00Z', '2026-01-01T12:05:00Z', '2h 5m'],
    ['2026-01-01T10:00:00Z', '2026-01-03T13:00:00Z', '2d 3h'],
    ['2026-01-01T10:00:10Z', '2026-01-01T10:00:00Z', '0s'],
  ])('%s to %s is %s', (since, now, text) => {
    expect(waitedFor(since, at(now))).toBe(text);
  });
});
