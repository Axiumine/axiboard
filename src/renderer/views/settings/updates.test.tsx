// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › Application: the app's version, "Check for updates" and what the updater says, and the listener that
// goes with the form (the settings kept every earlier form alive while it stayed).
import { afterEach, expect, test, vi } from 'vitest';
import { bindUpdates } from './updates';

type Listener = (type: string, data: { version?: string; percent?: number }) => void;
const setApi = (api: unknown): void => { (window as unknown as { api: unknown }).api = api; };
afterEach(() => { setApi(undefined); });

/** A form with these elements of the updates part, by id. */
function form(...ids: string[]): HTMLElement {
  const body = document.createElement('div');
  for (const id of ids) {
    const el = document.createElement(id.endsWith('-btn') ? 'button' : 'span');
    el.id = id;
    body.appendChild(el);
  }
  return body;
}

const FULL = ['sv-current-version', 'sv-check-updates-btn', 'sv-update-status'];

test('shows the version, checks on a click, says what the updater says, and stops listening when asked', async () => {
  const listeners: Listener[] = [];
  const off = vi.fn();
  const updaterCheck = vi.fn();
  setApi({
    getAppVersion: () => Promise.resolve('1.7.0'),
    updaterCheck,
    onUpdaterEvent: (cb: Listener) => { listeners.push(cb); return off; },
  });
  const body = form(...FULL);
  const stop = bindUpdates(body);
  await vi.waitFor(() => { expect(body.querySelector('#sv-current-version')?.textContent).toBe('v1.7.0'); });

  body.querySelector<HTMLButtonElement>('#sv-check-updates-btn')?.click();
  expect(updaterCheck).toHaveBeenCalledTimes(1);

  const status = (): string | null | undefined => body.querySelector('#sv-update-status')?.textContent;
  const said: Array<[string, { version?: string; percent?: number }, string]> = [
    ['checking', {}, '— checking…'],
    ['update-available', { version: '1.8.0' }, '— v1.8.0 available'],
    ['update-not-available', {}, '— up to date'],
    ['download-progress', { percent: 41.6 }, '— downloading 42%'],
    ['download-progress', {}, '— downloading 0%'],
    ['update-downloaded', { version: '1.8.0' }, '— v1.8.0 ready, restart to update'],
    ['error', {}, '— check failed'],
  ];
  for (const [type, data, text] of said) {
    for (const listener of listeners) listener(type, data);
    expect(status(), type).toBe(text);
  }
  for (const listener of listeners) listener('something-else', {});
  expect(status(), 'an event it does not know changes nothing').toBe('— check failed');

  expect(stop).toBe(off);
});

test('a form without the button binds nothing, and one without the status line ignores the updater', async () => {
  const onUpdaterEvent = vi.fn((cb: Listener) => { cb('checking', {}); return () => undefined; });
  setApi({ getAppVersion: () => Promise.resolve('1.7.0'), updaterCheck: vi.fn(), onUpdaterEvent });
  expect(bindUpdates(form('sv-update-status'))).toBeUndefined();
  expect(onUpdaterEvent).not.toHaveBeenCalled();

  const body = form('sv-current-version', 'sv-check-updates-btn');
  expect(typeof bindUpdates(body)).toBe('function');
  expect(onUpdaterEvent).toHaveBeenCalledTimes(1);
  await vi.waitFor(() => { expect(body.querySelector('#sv-current-version')?.textContent).toBe('v1.7.0'); });
});

test('a form without the version line still binds the rest', async () => {
  const version = Promise.resolve('1.7.0');
  setApi({ getAppVersion: () => version, updaterCheck: vi.fn(), onUpdaterEvent: () => undefined });
  const body = form('sv-check-updates-btn', 'sv-update-status');
  expect(bindUpdates(body)).toBeUndefined();
  await version;
  expect(body.querySelector('#sv-current-version')).toBeNull();
});
