// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Commits and Checks tabs, live (commits-checks.tsx): a commit's hash button and its timer, the keys and clicks on a commit,
// the empty states, a day with several commits, a log that scrolls, and a tab drawn as markup with no handlers.
import '../../../../testing/pull-requests-page-setup';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { Mock } from 'vitest';
import { Checks, CheckDot, Commits, When } from './commits-checks';
import type { ChecksLive, CommitsLive } from './commits-checks';
import type { Check, Commit } from './commits-checks-helpers';
import { first } from '../../../../testing/must';

const ICONS = { chevronRight: () => '<i></i>', globe: () => '<i data-i="globe"></i>', check: () => '<i></i>', x: () => '<i></i>', clock: () => '<i></i>' };
const NOW = new Date('2026-01-10T12:00:00Z');
const commit = (n: number, extra: Partial<Commit> = {}): Commit => ({ oid: `oid${n}`, short: `s${n}`, headline: `Commit ${n}`, author: 'dev-one', date: '2026-01-09T10:00:00Z', url: `https://github.com/acme/widgets/commit/oid${n}`, ...extra });

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const el = (selector: string): HTMLElement => first(document, selector);

type LiveMocks = { [K in keyof CommitsLive]: Mock<CommitsLive[K]> };

function makeCommitsLive(): LiveMocks {
  return {
    retry: vi.fn<CommitsLive['retry']>(),
    toggle: vi.fn<CommitsLive['toggle']>(),
    copySha: vi.fn<CommitsLive['copySha']>(),
    web: vi.fn<CommitsLive['web']>(),
    files: vi.fn<CommitsLive['files']>(() => <i data-files="1" />),
  };
}

describe('the date of a row', () => {
  test('a date has its text and is the title; no date, no text', () => {
    expect(
      render(<When iso="2026-01-09T10:00:00Z" now={NOW} />)
        .container.querySelector('.pr-when')
        ?.getAttribute('title'),
    ).toBe('2026-01-09T10:00:00Z');
    expect(render(<When iso={null} now={NOW} />).container.innerHTML).toBe('');
    expect(render(<When iso="nope" now={NOW} />).container.innerHTML).toBe('');
    expect(render(<CheckDot state="UNKNOWN" />).container.innerHTML).toBe('');
  });
});

describe('the Commits tab, live', () => {
  const open = (live: LiveMocks, list: Commit[], extra: object = {}) => render(<Commits entry={{ list }} openCommits={new Set()} now={NOW} icons={ICONS} live={live} {...extra} />);

  test('an entry with nothing in it says there are no commits', () => {
    expect(render(<Commits entry={{}} openCommits={new Set()} icons={ICONS} />).container.textContent).toBe('No commits.');
    expect(render(<Commits entry={{ list: [] }} openCommits={new Set()} icons={ICONS} />).container.textContent).toBe('No commits.');
  });

  test('commits of one day share its heading, commits of another have their own', () => {
    const { container } = open(makeCommitsLive(), [commit(1), commit(2), commit(3, { date: '2026-01-08T10:00:00Z' })]);
    expect([...container.querySelectorAll('.pr-day')].map((d) => d.textContent)).toEqual(['Commits on 9 Jan 2026', 'Commits on 8 Jan 2026']);
    expect(container.querySelectorAll('.pr-commit')).toHaveLength(3);
  });

  test('the hash button copies, shows a check for a moment, and goes back', () => {
    const live = makeCommitsLive();
    open(live, [commit(1)]);
    const sha = el('[data-act="copy-sha"]');
    fireEvent.click(sha);
    expect(live.copySha).toHaveBeenCalledWith(expect.objectContaining({ oid: 'oid1' }));
    expect(sha.className).toBe('pr-sha mono is-done');
    expect(live.toggle).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(1300);
    });
    expect(sha.className).toBe('pr-sha mono');
  });

  test('a commit taken away while its hash shows done leaves nothing to fire', () => {
    const live = makeCommitsLive();
    const view = open(live, [commit(1)]);
    fireEvent.click(el('[data-act="copy-sha"]'));
    view.unmount();
    expect(() => {
      vi.advanceTimersByTime(2000);
    }).not.toThrow();
  });

  test('a click on the commit opens it, a click on its tools does not, Enter and Space do, other keys and keys on a child do not', () => {
    const live = makeCommitsLive();
    open(live, [commit(1)]);
    const line = el('.pr-commit-row, [role="button"]');
    fireEvent.click(el('.pr-commit-title'));
    expect(live.toggle).toHaveBeenCalledTimes(1);
    fireEvent.click(el('.pr-commit-tools'));
    expect(live.toggle).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(line, { key: 'Enter' });
    fireEvent.keyDown(line, { key: ' ' });
    expect(live.toggle).toHaveBeenCalledTimes(3);
    fireEvent.keyDown(line, { key: 'a' });
    fireEvent.keyDown(el('.pr-commit-title'), { key: 'Enter' });
    expect(live.toggle).toHaveBeenCalledTimes(3);
  });

  test('the GitHub button opens the commit on the web, for a web address only', () => {
    const live = makeCommitsLive();
    open(live, [commit(1), commit(2, { url: null }), commit(3, { url: 'file:///x' })]);
    expect(document.querySelectorAll('[data-act="commit-web"]')).toHaveLength(1);
    fireEvent.click(el('[data-act="commit-web"]'));
    expect(live.web).toHaveBeenCalledWith(expect.objectContaining({ oid: 'oid1' }));
    expect(live.toggle).not.toHaveBeenCalled();
  });

  test('an open commit shows its message and its files', () => {
    const live = makeCommitsLive();
    render(<Commits entry={{ list: [commit(1, { body: 'Longer message' }), commit(2)] }} openCommits={new Set(['oid1', 'oid2'])} now={NOW} icons={ICONS} live={live} />);
    expect(el('.pr-commit-body').textContent).toBe('Longer message');
    expect(document.querySelectorAll('.pr-commit-body')).toHaveLength(1);
    expect(document.querySelectorAll('[data-files="1"]')).toHaveLength(2);
  });

  test('without handlers a commit is markup: nothing answers a click, a key or the buttons', () => {
    const { container } = render(<Commits entry={{ list: [commit(1)], truncated: true }} openCommits={new Set(['oid1'])} now={NOW} icons={ICONS} />);
    fireEvent.click(el('.pr-commit-title'));
    fireEvent.keyDown(el('[role="button"]'), { key: 'Enter' });
    fireEvent.click(el('[data-act="copy-sha"]'));
    fireEvent.click(el('[data-act="commit-web"]'));
    expect(container.querySelector('.pr-commit-files')?.innerHTML).toBe('');
    expect(container.querySelector('.pr-footer')?.textContent).toContain('first 250 commits');
  });

  test('a page without a globe icon draws the web button empty', () => {
    render(<Commits entry={{ list: [commit(1)] }} openCommits={new Set()} icons={{}} />);
    expect(el('[data-act="commit-web"]').innerHTML).toBe('');
  });
});

describe('the Checks tab', () => {
  const check = (id: number, extra: Partial<Check> = {}): Check => ({ id, name: `job ${id}`, bucket: 'pass', status: 'COMPLETED', actions: true, runId: 90, ...extra });

  test('an entry with nothing in it has no checks', () => {
    expect(render(<Checks entry={{}} openLogs={new Set()} logs={new Map()} canOpenActions icons={ICONS} />).container.textContent).toBe('No checks on the last commit.');
  });

  test('a log of a live tab is scrolled to its end, and one with no handlers is just text', () => {
    const live: ChecksLive = { retry: vi.fn(), details: vi.fn(), actions: vi.fn(), log: vi.fn(), rerun: vi.fn(() => Promise.resolve(true)), scrollLog: vi.fn() };
    const entry = { list: [check(1)], summary: { pass: 1 } };
    const logs = new Map([[1, { text: '##[error]boom\nline' }]]);
    render(<Checks entry={entry} openLogs={new Set([1])} logs={logs} canOpenActions icons={ICONS} live={live} />);
    expect(live.scrollLog).toHaveBeenCalledWith(1, document.querySelector('.pr-log'));
    cleanup();
    const view = render(<Checks entry={entry} openLogs={new Set([1])} logs={logs} canOpenActions icons={ICONS} />);
    expect(view.container.querySelector('.pr-log-error')?.textContent).toBe('boom');
    expect(live.scrollLog).toHaveBeenCalledTimes(1);
  });
});
