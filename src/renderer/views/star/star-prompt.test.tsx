// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The box that asks for a star: GitHub is asked only once the box is due, and what it answers decides.
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { GithubStar } from '../../../common/repository';
import { StarPrompt } from './star-prompt';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const KEY = 'starBox';

beforeEach(() => {
  vi.useFakeTimers({ now: Date.UTC(2026, 11, 1) });
  localStorage.clear();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** A prompt over `usageMs` of use, with a GitHub that answers `answer`; `shown()` is the last the box was told. */
function prompt(answer: GithubStar | Error, usageMs = HOUR) {
  localStorage.setItem(KEY, JSON.stringify({ usageMs }));
  const ask = vi.fn(() => (answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer)));
  const show = vi.fn<(due: boolean) => void>();
  const open = vi.fn();
  return { it: new StarPrompt({ ask, show, open }), ask, open, shown: () => show.mock.lastCall?.[0] };
}
const saved = (): unknown => JSON.parse(localStorage.getItem(KEY) ?? 'null');

test('before an hour of use GitHub is not asked', async () => {
  const { it, ask, shown } = prompt('not-starred', 0);
  await it.use(MINUTE);
  expect(saved()).toEqual({ usageMs: MINUTE, hiddenUntil: 0, settled: false });
  expect(ask).not.toHaveBeenCalled();
  expect(shown()).toBe(false);
});

test('with nothing saved yet the count starts from zero', async () => {
  const { it } = prompt('not-starred');
  localStorage.clear();
  await it.use(MINUTE);
  expect(saved()).toEqual({ usageMs: MINUTE, hiddenUntil: 0, settled: false });
});

test('no star: the box shows, and GitHub is asked once', async () => {
  const { it, ask, shown } = prompt('not-starred', 59 * MINUTE);
  await it.use(MINUTE);
  expect(shown()).toBe(true);
  await it.use(MINUTE);
  expect(shown()).toBe(true);
  expect(ask).toHaveBeenCalledTimes(1);
});

test('a star is there: never again', async () => {
  const { it, ask, shown } = prompt('starred');
  await it.use(MINUTE);
  expect(shown()).toBe(false);
  expect(saved()).toMatchObject({ settled: true });
  vi.advanceTimersByTime(400 * DAY);
  await it.use(MINUTE);
  expect(shown()).toBe(false);
  expect(ask).toHaveBeenCalledTimes(1);
});

test.each([
  ['an error', 'error' as const],
  ['a call that fails', new Error('no channel')],
])('%s: no box, and GitHub is asked again an hour later', async (_name, answer) => {
  const { it, ask, shown } = prompt(answer);
  await it.use(MINUTE);
  expect(shown()).toBe(false);
  vi.advanceTimersByTime(HOUR - 1);
  await it.use(MINUTE);
  expect(ask).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(1);
  ask.mockResolvedValue('not-starred');
  await it.use(MINUTE);
  expect(ask).toHaveBeenCalledTimes(2);
  expect(shown()).toBe(true);
});

test('while GitHub is being asked it is not asked again', async () => {
  const { it, ask, shown } = prompt('not-starred');
  const answers: ((star: GithubStar) => void)[] = [];
  ask.mockImplementation(
    () =>
      new Promise<GithubStar>((resolve) => {
        answers.push(resolve);
      }),
  );
  const first = it.use(MINUTE);
  await it.use(MINUTE);
  expect(shown()).toBe(false);
  answers[0]?.('not-starred');
  await first;
  expect(ask).toHaveBeenCalledTimes(1);
  expect(shown()).toBe(true);
});

test('its X: away for 30 days, then GitHub is asked again', async () => {
  const { it, ask, open, shown } = prompt('not-starred');
  await it.use(MINUTE);
  it.close();
  expect(shown()).toBe(false);
  expect(open).not.toHaveBeenCalled();
  await it.use(MINUTE);
  expect(shown()).toBe(false);
  vi.advanceTimersByTime(30 * DAY);
  await it.use(MINUTE);
  expect(ask).toHaveBeenCalledTimes(2);
  expect(shown()).toBe(true);
});

test('Star opens the repository; the account is asked about again after 30 days', async () => {
  const { it, ask, open, shown } = prompt('not-starred');
  await it.use(MINUTE);
  it.star();
  expect(open).toHaveBeenCalledExactlyOnceWith('https://github.com/Axiumine/axiboard');
  expect(shown()).toBe(false);
  expect(saved()).toMatchObject({ settled: false, hiddenUntil: Date.now() + 30 * DAY });
  vi.advanceTimersByTime(30 * DAY);
  ask.mockResolvedValue('starred');
  await it.use(MINUTE);
  expect(shown()).toBe(false);
  expect(saved()).toMatchObject({ settled: true });
});

test('no account: the box shows, and once Star was pressed it never comes back', async () => {
  const { it, shown } = prompt('no-account');
  await it.use(MINUTE);
  expect(shown()).toBe(true);
  it.star();
  expect(shown()).toBe(false);
  expect(saved()).toMatchObject({ settled: true });
});

test('no account and the X: back after 30 days', async () => {
  const { it, shown } = prompt('no-account');
  await it.use(MINUTE);
  it.close();
  expect(saved()).toMatchObject({ settled: false });
  vi.advanceTimersByTime(30 * DAY);
  await it.use(MINUTE);
  expect(shown()).toBe(true);
});

test('a storage that cannot be read or written does not stop the app', async () => {
  const { it, shown } = prompt('not-starred');
  localStorage.setItem(KEY, '{');
  await it.use(MINUTE);
  expect(shown()).toBe(false);
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('full');
  });
  await expect(it.use(MINUTE)).resolves.toBeUndefined();
});
