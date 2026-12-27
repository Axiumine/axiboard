// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Open with the default application (openWithDefaultApp in files-tab.tsx): a refusal of the main process and a call
// that throws both end in an alert that says what went wrong, or the generic line when nothing is said.
// Run: npx vitest run src/renderer/views/project-files/files-tab.open-with.test.tsx
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Mock } from 'vitest';
import { unchecked } from '../../../../testing/stand-in';
import { openWithApp, openWithDefaultApp } from './files-tab';

const GENERIC = 'Could not open the file in its default application.';
let alerts: Mock<(message: unknown) => void>;
let openFileExternally: Mock<(filePath: string, root: string) => Promise<unknown>>;

beforeEach(() => {
  alerts = vi.fn();
  openFileExternally = vi.fn();
  vi.stubGlobal('alert', alerts);
  Reflect.set(window, 'api', { openFileExternally });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

test('a file the system opens raises no alert', async () => {
  openFileExternally.mockResolvedValue({ ok: true });
  await openWithDefaultApp('/proj', 'docs/a.pdf');
  expect(openFileExternally).toHaveBeenCalledWith('/proj/docs/a.pdf', '/proj');
  expect(alerts).not.toHaveBeenCalled();
});

test('a refusal says its reason, or the generic line without one', async () => {
  openFileExternally.mockResolvedValueOnce({ ok: false, error: 'No app' });
  await openWithDefaultApp('/proj', 'docs/a.pdf');
  openFileExternally.mockResolvedValueOnce(null);
  await openWithDefaultApp('/proj', 'docs/a.pdf');
  expect(alerts.mock.calls).toEqual([['No app'], [GENERIC]]);
});

test('a call that throws says its message, or the generic line without one', async () => {
  openFileExternally.mockRejectedValueOnce(new Error('Bridge is down'));
  await openWithDefaultApp('/proj', 'docs/a.pdf');
  openFileExternally.mockRejectedValueOnce(new Error(''));
  await openWithDefaultApp('/proj', 'docs/a.pdf');
  expect(alerts.mock.calls).toEqual([['Bridge is down'], [GENERIC]]);
});

test('the application picked for a file: a call that throws what is no Error says the generic line', async () => {
  Reflect.set(window, 'api', { openFileWithApp: vi.fn(() => Promise.reject(unchecked<Error>('gone'))) });
  await openWithApp('/proj', 'docs/a.pdf', null);
  expect(alerts.mock.calls).toEqual([['Could not open the file.']]);
});
