// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// takeIssueRead and readIssuePage: how an issue page is read, and what the read gives, put into the page's detail.
// Run: npx vitest run src/renderer/views/issues/read-issue.test.tsx
import { describe, expect, test, vi } from 'vitest';
import { readIssuePage, takeIssueRead } from './read-issue';

type Detail = { head: string | null; items: string[]; error: string | null };
const empty = { items: [] as string[] };

describe('takeIssueRead', () => {
  test('a failed read says why, and keeps what was read', () => {
    const detail: Detail = { head: 'old', items: ['a'], error: null };
    expect(takeIssueRead(detail, { ok: false, error: 'No.' }, false, empty)).toBeNull();
    expect(detail).toEqual({ head: 'old', items: ['a'], error: 'No.' });
  });

  test('a failed read without a reason says it could not read the issue', () => {
    const detail: Detail = { head: null, items: [], error: null };
    expect(takeIssueRead(detail, {}, true, empty)).toBeNull();
    expect(detail.error).toBe('Could not read the issue.');
  });

  test('the first page takes the head and replaces the notes', () => {
    const detail: Detail = { head: 'old', items: ['a'], error: null };
    const timeline = { items: ['b', 'c'] };
    expect(takeIssueRead(detail, { ok: true, issue: 'new', timeline }, false, empty)).toBe(timeline);
    expect(detail).toEqual({ head: 'new', items: ['b', 'c'], error: null });
  });

  test('the next page adds its notes, and an answer without issue or timeline changes nothing else', () => {
    const detail: Detail = { head: 'old', items: ['a'], error: null };
    expect(takeIssueRead(detail, { ok: true, timeline: { items: ['b'] } }, true, empty)).toEqual({ items: ['b'] });
    expect(detail).toEqual({ head: 'old', items: ['a', 'b'], error: null });
    expect(takeIssueRead(detail, { ok: true }, true, empty)).toBe(empty);
    expect(detail.items).toEqual(['a', 'b']);
  });
});

type Reading = Detail & { request: number; loading: boolean; loadingMore: boolean };
const reading = (): Reading => ({ head: null, items: [], error: 'old', request: 0, loading: false, loadingMore: false });

describe('readIssuePage', () => {
  test('marks the page as being read, tells the view, reads, then gives the answer and tells the view again', async () => {
    const detail = reading();
    const seen: string[] = [];
    const view = {
      bump: vi.fn(() => {
        seen.push(`bump ${detail.loading}/${detail.loadingMore}/${detail.error}`);
      }),
    };
    const fetch = vi.fn(() => {
      seen.push('fetch');
      return Promise.resolve('answer');
    });
    const apply = vi.fn((answer: string) => {
      seen.push(`apply ${answer} ${detail.loading}/${detail.loadingMore}`);
    });
    await readIssuePage(view, detail, false, { fetch, apply });
    expect(seen).toEqual(['bump true/false/null', 'fetch', 'apply answer false/false', 'bump false/false/null']);
    expect(detail.request).toBe(1);
  });

  test('reading the next page marks it as more being read', async () => {
    const detail = reading();
    const marks: boolean[][] = [];
    const view = {
      bump: () => {
        marks.push([detail.loading, detail.loadingMore]);
      },
    };
    await readIssuePage(view, detail, true, { fetch: () => Promise.resolve(1), apply: () => {} });
    expect(marks).toEqual([
      [false, true],
      [false, false],
    ]);
  });

  test('an answer that a newer read has overtaken is dropped, and the newer read keeps its marks', async () => {
    const detail = reading();
    const view = { bump: vi.fn() };
    const apply = vi.fn();
    let finish: (value: string) => void = () => {};
    const first = readIssuePage(view, detail, false, {
      fetch: () =>
        new Promise<string>((resolve) => {
          finish = resolve;
        }),
      apply,
    });
    detail.request++;
    finish('late');
    await first;
    expect(apply).not.toHaveBeenCalled();
    expect(view.bump).toHaveBeenCalledTimes(1);
    expect(detail.loading).toBe(true);
  });
});
