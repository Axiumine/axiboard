// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The box that asks for a star on GitHub, as it sits under the projects list: it shows when it is due, counts the main
// window's time of use only, and its buttons open the repository or put it away.
import { act } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { installStarIsland } from './island';
import { must } from '../../../../testing/must';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const shell = vi.hoisted(() => ({ project: false, session: false }));
vi.mock('../../app/shell/state', async (orig) => ({
  ...(await orig<object>()),
  projectWindow: () => shell.project,
  sessionWindow: () => shell.session,
}));

const api = { getGithubStar: vi.fn(), openExternal: vi.fn() };
const bar = (): HTMLElement => must(document.getElementById('donate-bar'));
const press = (selector: string): void => {
  act(() => {
    bar().querySelector<HTMLElement>(selector)?.click();
  });
};
const pass = (ms: number): Promise<void> =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

/** The page with the bar, in use for `usageMs`, its box mounted. */
function page(usageMs: number): void {
  localStorage.setItem('starBox', JSON.stringify({ usageMs }));
  document.body.innerHTML = '<div id="donate-bar"></div>';
  act(() => {
    installStarIsland();
  });
}

beforeEach(() => {
  vi.useFakeTimers({ now: Date.UTC(2026, 11, 1) });
  localStorage.clear();
  Object.assign(shell, { project: false, session: false });
  api.getGithubStar.mockReset().mockResolvedValue('not-starred');
  api.openExternal.mockReset();
  Object.assign(window, { api: api });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

test('it comes after an hour of use, and asks for a star, not for money', async () => {
  page(0);
  expect(bar().classList.contains('due')).toBe(false);
  await pass(HOUR - MINUTE);
  expect(bar().classList.contains('due')).toBe(false);
  expect(api.getGithubStar).not.toHaveBeenCalled();
  await pass(MINUTE);
  expect(bar().classList.contains('due')).toBe(true);
  expect(bar().textContent).toBe('Enjoying Axiboard?A star on GitHub helps others find it.Star on GitHub');
  expect(bar().querySelector('select')).toBeNull();
});

test('an account that starred the repository never sees it', async () => {
  api.getGithubStar.mockResolvedValue('starred');
  page(HOUR);
  await pass(5 * MINUTE);
  expect(bar().classList.contains('due')).toBe(false);
  expect(api.getGithubStar).toHaveBeenCalledTimes(1);
});

test('Star opens the repository on GitHub and the box goes', async () => {
  page(HOUR);
  await pass(MINUTE);
  press('.donate-btn');
  expect(api.openExternal).toHaveBeenCalledExactlyOnceWith('https://github.com/Axiumine/axiboard');
  expect(bar().classList.contains('due')).toBe(false);
});

test('its X puts it away and opens nothing', async () => {
  page(HOUR);
  await pass(MINUTE);
  press('.donate-close');
  expect(bar().classList.contains('due')).toBe(false);
  expect(api.openExternal).not.toHaveBeenCalled();
});

test('time with the window hidden is not use', async () => {
  page(HOUR);
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  await pass(5 * MINUTE);
  expect(api.getGithubStar).not.toHaveBeenCalled();
  expect(JSON.parse(localStorage.getItem('starBox') ?? 'null')).toEqual({ usageMs: HOUR });
});

test.each(['project', 'session'] as const)('a %s window has no projects list: it does not count', async (kind) => {
  shell[kind] = true;
  page(HOUR);
  await pass(5 * MINUTE);
  expect(api.getGithubStar).not.toHaveBeenCalled();
});

test('it stops counting when it is unmounted, and is mounted once the page has loaded', async () => {
  vi.spyOn(document, 'readyState', 'get').mockReturnValue('loading');
  page(HOUR);
  expect(bar().childElementCount).toBe(0);
  act(() => {
    document.dispatchEvent(new Event('DOMContentLoaded'));
  });
  expect(bar().querySelector('.donate-btn')).not.toBeNull();
  const { unmountIsland } = await import('../../app/mount');
  act(() => {
    unmountIsland(bar());
  });
  await pass(5 * MINUTE);
  expect(api.getGithubStar).not.toHaveBeenCalled();
});

test('a page without the bar has no box', () => {
  expect(() => {
    installStarIsland();
  }).not.toThrow();
});
