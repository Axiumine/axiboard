// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Session windows that come back at the start (restored-window.ts): what their page is told, and the layouts that stay.
// Run: npx vitest run src/renderer/views/session-window/restored-window.test.tsx
import { afterEach, expect, test, vi } from 'vitest';
import { must } from '../../../../testing/must';
import { dropClosedWindowLayouts, restoredWindow } from './restored-window';

const at = (search: string): void => {
  history.replaceState(null, '', `/${search}`);
};
const answering = (getSetting: () => Promise<unknown>): void => {
  Object.assign(window, { api: { getSetting } });
};

afterEach(() => {
  at('');
  sessionStorage.clear();
  vi.restoreAllMocks();
  Reflect.deleteProperty(window, 'api');
});

test('a window the user opens was nothing before; one opened again has its scope and its other sessions, once', () => {
  at('?sessionWindow=s1');
  expect(restoredWindow()).toBeNull();
  at('?sessionWindow=s1&windowScope=s0&windowSessions=s2%0As3');
  expect(restoredWindow()).toEqual({ scope: 's0', others: ['s2', 's3'] });
  expect(restoredWindow()).toEqual({ scope: 's0', others: [] });
  sessionStorage.clear();
  at('?sessionWindow=s1&windowScope=s0');
  expect(restoredWindow()).toEqual({ scope: 's0', others: [] });
});

test('the layouts of the windows that do not come back go; those of the ones that do, and of other views, stay', async () => {
  answering(() => Promise.resolve({ openWindows: [{ kind: 'session', scope: 's0' }, { kind: 'project', scope: 's9' }, null] }));
  const drop = vi.fn<(stale: (scope: string) => boolean) => void>();
  await dropClosedWindowLayouts(drop);
  const [stale] = must(drop.mock.calls[0]);
  expect(['window:s0', 'window:s9', 'window:gone', 'main'].map((scope) => stale(scope))).toEqual([false, true, true, false]);
  answering(() => Promise.resolve(null));
  await dropClosedWindowLayouts(drop);
  const [next] = must(drop.mock.calls[1]);
  expect(next('window:s0')).toBe(true);
});

test('when the settings cannot be read no layout goes', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  answering(() => Promise.reject(new Error('no answer')));
  const drop = vi.fn();
  await dropClosedWindowLayouts(drop);
  expect(drop).not.toHaveBeenCalled();
  expect(warn).toHaveBeenCalledTimes(1);
});
