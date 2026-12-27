// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Activity tab's hooks: the settings, the overview and the pages of actions, each read again when the main process says so.
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { ALL_ON, changeListeners, deferred, installApi, makeAction, makeOverview, makePage, sinceArg } from './activity.scenarios';
import { SETTLE_MS, useActivity } from './use-activity';
import { useActivitySettings } from './use-activity-settings';
import { PAGE, useActionPages } from './use-action-pages';

let restore: (() => void) | null = null;
afterEach(() => {
  restore?.();
  restore = null;
  vi.useRealTimers();
});
/** The tab is in the page. */
const SHOWN = (): boolean => true;
const flush = (): Promise<void> =>
  act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });

describe('useActivitySettings', () => {
  test('reads the settings, saves a switch and reads again when something changed', async () => {
    const changes = changeListeners();
    const getActivitySettings = vi.fn().mockResolvedValue(ALL_ON);
    const saveActivitySetting = vi.fn().mockResolvedValue({ ...ALL_ON, cost: false });
    restore = installApi({ getActivitySettings, saveActivitySetting, onActivityChanged: changes.api });
    const { result, unmount } = renderHook(() => useActivitySettings('p1'));
    expect(result.current.settings).toBeNull();
    await waitFor(() => expect(result.current.settings).toEqual(ALL_ON));
    let error: string | null = 'x';
    await act(async () => {
      error = await result.current.save('cost', false);
    });
    expect(error).toBeNull();
    expect(saveActivitySetting).toHaveBeenCalledWith('p1', 'cost', false);
    expect(result.current.settings).toEqual({ ...ALL_ON, cost: false });
    getActivitySettings.mockResolvedValue({ ...ALL_ON, view: false });
    act(() => changes.fire('other'));
    await flush();
    expect(getActivitySettings).toHaveBeenCalledTimes(1);
    act(() => changes.fire(null));
    await waitFor(() => expect(result.current.settings?.view).toBe(false));
    act(() => changes.fire('p1'));
    await waitFor(() => expect(getActivitySettings).toHaveBeenCalledTimes(3));
    unmount();
    expect(changes.count()).toBe(0);
  });

  test('a failed read keeps what was shown, and a failed save says why', async () => {
    const getActivitySettings = vi.fn().mockResolvedValueOnce(ALL_ON).mockResolvedValueOnce({ error: 'no' }).mockRejectedValueOnce(new Error('down'));
    const saveActivitySetting = vi.fn().mockResolvedValueOnce({ error: 'Not saved.' }).mockRejectedValueOnce(new Error('gone'));
    const changes = changeListeners();
    restore = installApi({ getActivitySettings, saveActivitySetting, onActivityChanged: changes.api });
    const { result } = renderHook(() => useActivitySettings('p1'));
    await waitFor(() => expect(result.current.settings).toEqual(ALL_ON));
    act(() => changes.fire('p1'));
    await waitFor(() => expect(getActivitySettings).toHaveBeenCalledTimes(2));
    act(() => changes.fire('p1'));
    await waitFor(() => expect(getActivitySettings).toHaveBeenCalledTimes(3));
    await flush();
    expect(result.current.settings).toEqual(ALL_ON);
    let error: string | null = null;
    await act(async () => {
      error = await result.current.save('index', true);
    });
    expect(error).toBe('Not saved.');
    await act(async () => {
      error = await result.current.save('index', true);
    });
    expect(error).toBe('gone');
  });

  test('where there is no activity, there are no settings and a save says so', async () => {
    restore = installApi({});
    const { result } = renderHook(() => useActivitySettings('p1'));
    await flush();
    expect(result.current.settings).toBeNull();
    let error: string | null = null;
    await act(async () => {
      error = await result.current.save('index', false);
    });
    expect(error).toMatch(/not available/);
  });
});

describe('useActivity', () => {
  test('reads the overview for the period, and keeps it on screen while another period is read', async () => {
    const pending = deferred();
    const getActivity = vi
      .fn()
      .mockResolvedValueOnce(makeOverview())
      .mockImplementationOnce(() => pending.promise);
    restore = installApi({ getActivity });
    const { result, rerender } = renderHook(({ period }) => useActivity('p1', period, SHOWN), { initialProps: { period: 'all' as 'all' | 'week' } });
    expect(result.current.overview).toBeNull();
    await waitFor(() => expect(result.current.overview?.totals.actions).toBe(20));
    expect(getActivity).toHaveBeenLastCalledWith('p1', undefined);
    expect(result.current.refreshing).toBe(false);
    rerender({ period: 'week' });
    expect(sinceArg(getActivity.mock.lastCall)).toMatch(/^\d{4}-/);
    expect(result.current.overview?.totals.actions).toBe(20);
    expect(result.current.refreshing).toBe(true);
    await act(async () => {
      pending.resolve(makeOverview({ totals: { sessions: 1, actions: 5, errors: 0, agents: 0 } }));
      await Promise.resolve();
    });
    expect(result.current.overview?.totals.actions).toBe(5);
    expect(result.current.refreshing).toBe(false);
  });

  test('an error with an overview keeps the overview; try again reads it once more', async () => {
    const getActivity = vi.fn().mockResolvedValueOnce(makeOverview()).mockResolvedValueOnce({ error: 'Index is busy.' }).mockRejectedValueOnce(new Error('down')).mockResolvedValue(makeOverview());
    restore = installApi({ getActivity });
    const { result, rerender } = renderHook(({ period }) => useActivity('p1', period, SHOWN), { initialProps: { period: 'all' as 'all' | 'month' | 'week' } });
    await waitFor(() => expect(result.current.overview).not.toBeNull());
    rerender({ period: 'month' });
    await waitFor(() => expect(result.current.error).toBe('Index is busy.'));
    expect(result.current.overview).not.toBeNull();
    rerender({ period: 'week' });
    await waitFor(() => expect(result.current.error).toBe('down'));
    act(() => result.current.retry());
    await waitFor(() => expect(result.current.error).toBeNull());
    expect(result.current.overview).not.toBeNull();
  });

  test('an error with nothing read shows no overview, and try again starts from the loading', async () => {
    const getActivity = vi.fn().mockResolvedValueOnce({ error: 'No project.' }).mockResolvedValue(makeOverview());
    restore = installApi({ getActivity });
    const { result } = renderHook(() => useActivity('p1', 'all', SHOWN));
    await waitFor(() => expect(result.current.error).toBe('No project.'));
    expect(result.current.overview).toBeNull();
    act(() => result.current.retry());
    expect(result.current.error).toBeNull();
    await waitFor(() => expect(result.current.overview).not.toBeNull());
  });

  test('says so where there is no activity', async () => {
    restore = installApi({});
    const { result } = renderHook(() => useActivity('p1', 'all', SHOWN));
    await waitFor(() => expect(result.current.error).toMatch(/not available/));
  });

  test('events of one read are gathered into one new read, and only those of this project count', async () => {
    const changes = changeListeners();
    const getActivity = vi.fn().mockResolvedValue(makeOverview());
    restore = installApi({ getActivity, onActivityChanged: changes.api });
    const { result, unmount } = renderHook(() => useActivity('p1', 'all', SHOWN));
    await waitFor(() => expect(result.current.overview).not.toBeNull());
    vi.useFakeTimers();
    act(() => changes.fire('other'));
    act(() => {
      vi.advanceTimersByTime(SETTLE_MS * 2);
    });
    expect(getActivity).toHaveBeenCalledTimes(1);
    act(() => {
      changes.fire('p1');
      changes.fire(null);
      changes.fire('p1');
    });
    act(() => {
      vi.advanceTimersByTime(SETTLE_MS);
    });
    expect(getActivity).toHaveBeenCalledTimes(2);
    expect(result.current.round).toBe(1);
    act(() => changes.fire('p1'));
    unmount();
    act(() => {
      vi.advanceTimersByTime(SETTLE_MS * 2);
    });
    expect(getActivity).toHaveBeenCalledTimes(2);
  });

  test('the answer of a read that was left is dropped', async () => {
    const first = deferred();
    const getActivity = vi
      .fn()
      .mockImplementationOnce(() => first.promise)
      .mockResolvedValue(makeOverview({ totals: { sessions: 1, actions: 7, errors: 0, agents: 0 } }));
    restore = installApi({ getActivity });
    const { result, rerender } = renderHook(({ period }) => useActivity('p1', period, SHOWN), { initialProps: { period: 'all' as 'all' | 'week' } });
    rerender({ period: 'week' });
    await waitFor(() => expect(result.current.overview?.totals.actions).toBe(7));
    await act(async () => {
      first.resolve(makeOverview());
      await Promise.resolve();
    });
    expect(result.current.overview?.totals.actions).toBe(7);
  });
});

describe('useActionPages', () => {
  const actions = (from: number, count: number) => Array.from({ length: count }, (_, index) => makeAction({ id: from + index }));

  test('reads the first page, then the next after the last action', async () => {
    const searchActivity = vi
      .fn()
      .mockResolvedValueOnce(makePage(actions(1, 2), true))
      .mockResolvedValueOnce(makePage(actions(3, 1)));
    restore = installApi({ searchActivity });
    const { result } = renderHook(() => useActionPages('p1', { sessionId: 's1' }, 0));
    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.actions).toHaveLength(2));
    expect(searchActivity).toHaveBeenCalledWith('p1', { sessionId: 's1', limit: PAGE });
    expect(result.current.more).toBe(true);
    act(() => {
      result.current.showMore();
      result.current.showMore();
    });
    expect(result.current.loadingMore).toBe(true);
    await waitFor(() => expect(result.current.actions.map((one) => one.id)).toEqual([1, 2, 3]));
    expect(searchActivity).toHaveBeenLastCalledWith('p1', { sessionId: 's1', after: 2, limit: PAGE });
    expect(result.current.more).toBe(false);
    act(() => result.current.showMore());
    expect(searchActivity).toHaveBeenCalledTimes(2);
  });

  test('a new search starts from nothing; the same one read again replaces the list in one step', async () => {
    const searchActivity = vi
      .fn()
      .mockResolvedValueOnce(makePage(actions(1, 2)))
      .mockResolvedValueOnce(makePage(actions(10, 1)))
      .mockResolvedValueOnce(makePage(actions(10, 3)));
    restore = installApi({ searchActivity });
    const { result, rerender } = renderHook(({ text, round }) => useActionPages('p1', { text }, round), { initialProps: { text: 'a', round: 0 } });
    await waitFor(() => expect(result.current.actions).toHaveLength(2));
    rerender({ text: 'b', round: 0 });
    expect(result.current.actions).toEqual([]);
    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.actions).toHaveLength(1));
    rerender({ text: 'b', round: 1 });
    expect(result.current.actions).toHaveLength(1);
    expect(result.current.loading).toBe(false);
    await waitFor(() => expect(result.current.actions).toHaveLength(3));
    expect(searchActivity).toHaveBeenLastCalledWith('p1', { text: 'b', limit: PAGE });
  });

  test('a list longer than a page is read again as far as it goes', async () => {
    const searchActivity = vi
      .fn()
      .mockResolvedValueOnce(makePage(actions(1, 150)))
      .mockResolvedValue(makePage(actions(1, 150)));
    restore = installApi({ searchActivity });
    const { result, rerender } = renderHook(({ round }) => useActionPages('p1', {}, round), { initialProps: { round: 0 } });
    await waitFor(() => expect(result.current.actions).toHaveLength(150));
    rerender({ round: 1 });
    await waitFor(() => expect(searchActivity).toHaveBeenCalledTimes(2));
    expect(searchActivity).toHaveBeenLastCalledWith('p1', { limit: 150 });
  });

  test('errors: the first page, the next one, and where there is no search; try again reads once more', async () => {
    const searchActivity = vi
      .fn()
      .mockResolvedValueOnce({ error: 'Not now.' })
      .mockResolvedValueOnce(makePage(actions(1, 1), true))
      .mockRejectedValueOnce(new Error('lost'))
      .mockResolvedValue(makePage(actions(2, 1)));
    restore = installApi({ searchActivity });
    const { result } = renderHook(() => useActionPages('p1', {}, 0));
    await waitFor(() => expect(result.current.error).toBe('Not now.'));
    expect(result.current.loading).toBe(false);
    act(() => result.current.retry());
    expect(result.current.error).toBeNull();
    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.actions).toHaveLength(1));
    act(() => result.current.showMore());
    await waitFor(() => expect(result.current.error).toBe('lost'));
    expect(result.current.actions).toHaveLength(1);
    expect(result.current.loadingMore).toBe(false);
    act(() => result.current.retry());
    expect(result.current.loading).toBe(false);
    await waitFor(() => expect(result.current.error).toBeNull());
  });

  test('the answer of a search that was left before it came is dropped', async () => {
    const first = deferred();
    const searchActivity = vi
      .fn()
      .mockImplementationOnce(() => first.promise)
      .mockResolvedValue(makePage(actions(5, 1)));
    restore = installApi({ searchActivity });
    const { result, rerender } = renderHook(({ text }) => useActionPages('p1', { text }, 0), { initialProps: { text: 'a' } });
    rerender({ text: 'b' });
    await waitFor(() => expect(result.current.actions.map((one) => one.id)).toEqual([5]));
    await act(async () => {
      first.resolve(makePage(actions(1, 1)));
      await Promise.resolve();
    });
    expect(result.current.actions.map((one) => one.id)).toEqual([5]);
  });

  test('says so where there is no activity, and drops the answer of a next page that was left', async () => {
    restore = installApi({});
    const none = renderHook(() => useActionPages('p1', {}, 0));
    await waitFor(() => expect(none.result.current.error).toMatch(/not available/));
    none.unmount();
    restore();
    const late = deferred();
    const searchActivity = vi
      .fn()
      .mockResolvedValueOnce(makePage(actions(1, 1), true))
      .mockImplementationOnce(() => late.promise)
      .mockResolvedValue(makePage(actions(50, 1)));
    restore = installApi({ searchActivity });
    const { result, rerender } = renderHook(({ text }) => useActionPages('p1', { text }, 0), { initialProps: { text: 'a' } });
    await waitFor(() => expect(result.current.actions).toHaveLength(1));
    act(() => result.current.showMore());
    rerender({ text: 'b' });
    await waitFor(() => expect(result.current.actions.map((one) => one.id)).toEqual([50]));
    await act(async () => {
      late.resolve(makePage(actions(9, 1)));
      await Promise.resolve();
    });
    expect(result.current.actions.map((one) => one.id)).toEqual([50]);
    await act(async () => {
      await Promise.resolve();
    });
  });
});
