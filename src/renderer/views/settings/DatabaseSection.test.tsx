// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › Application › Database: what it says of the file, and compacting it.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { compactedText, spaceText } from '../../../../shared/src/maintenance-text';
import type { CompactResult, DatabaseState } from '../../../../shared/src/maintenance-types';
import { DatabaseSection } from './DatabaseSection';
import { unchecked } from '../../../../testing/stand-in';

const MB = 1024 * 1024;
const STATE: DatabaseState = {
  bytes: 186 * MB,
  freeBytes: 13 * MB,
  compacting: false,
  parts: [
    { part: 'search', bytes: 131 * MB },
    { part: 'sessions', bytes: 37 * MB },
    { part: 'other', bytes: 2 * MB },
    { part: 'factory', bytes: 4096 },
  ],
};
const api = {
  getDatabaseSpace: vi.fn<() => Promise<DatabaseState | { error: string }>>(),
  compactDatabase: vi.fn<() => Promise<CompactResult | { error: string }>>(),
  onDatabaseChanged: vi.fn<(listener: () => void) => () => void>(() => () => undefined),
};
const button = (): HTMLButtonElement => screen.getByRole('button');
const said = (id: string): string => document.getElementById(id)?.textContent ?? '';
const settle = (): Promise<void> =>
  act(async () => {
    await Promise.resolve();
  });
const changed = async (): Promise<void> => {
  act(() => {
    api.onDatabaseChanged.mock.lastCall?.[0]();
  });
  await settle();
};

beforeEach(() => {
  vi.clearAllMocks();
  api.getDatabaseSpace.mockResolvedValue(STATE);
  Reflect.set(window, 'api', api);
});
afterEach(() => {
  cleanup();
  Reflect.deleteProperty(window, 'api');
});

test('the words: the parts from 1 MB up, the small ones with the rest, and what is empty', () => {
  expect(spaceText(STATE)).toBe('186 MB, at least 13 MB of it empty: search index 131 MB, sessions 37 MB, the rest 2 MB.');
  expect(spaceText({ bytes: 3 * MB, freeBytes: 4096, parts: [{ part: 'plans', bytes: 3 * MB }] })).toBe('3 MB: plans 3 MB.');
  expect(
    spaceText({
      bytes: 20 * MB,
      freeBytes: 4096,
      parts: [
        { part: 'other', bytes: 20 * MB },
        { part: 'plans', bytes: 4096 },
      ],
    }),
  ).toBe('20 MB.');
  expect(compactedText({ before: 186 * MB, after: 141 * MB })).toBe('It took 186 MB, now 141 MB.');
});

test('it says how large the database is, and compacts it when asked', async () => {
  render(<DatabaseSection />);
  expect([said('sv-database-space'), button().disabled]).toEqual(['Reading…', true]);
  await settle();
  expect(said('sv-database-space')).toBe('186 MB, at least 13 MB of it empty: search index 131 MB, sessions 37 MB, the rest 2 MB.');
  expect([button().textContent, button().disabled]).toEqual(['Compact now', false]);

  let done: (result: CompactResult) => void = vi.fn();
  api.compactDatabase.mockReturnValue(
    new Promise((resolve) => {
      done = resolve;
    }),
  );
  fireEvent.click(button());
  api.getDatabaseSpace.mockResolvedValue({ ...STATE, compacting: true });
  await changed();
  expect([button().textContent, button().disabled]).toEqual(['Compacting…', true]);

  done({ before: 186 * MB, after: 141 * MB });
  api.getDatabaseSpace.mockResolvedValue({ ...STATE, bytes: 141 * MB, freeBytes: 0 });
  await changed();
  expect(said('sv-database-status')).toBe('It took 186 MB, now 141 MB.');
  expect(said('sv-database-space')).toMatch(/^141 MB: /);
  expect(button().disabled).toBe(false);
});

test('it says why it was not compacted', async () => {
  api.compactDatabase.mockResolvedValue({ error: 'The disk needs 410 MB free to compact the database.' });
  render(<DatabaseSection />);
  await settle();
  fireEvent.click(button());
  await settle();
  expect(said('sv-database-status')).toBe('It was not compacted. The disk needs 410 MB free to compact the database.');
});

test('an answer that is an error, one that comes late, and a page without the call change nothing', async () => {
  api.getDatabaseSpace.mockResolvedValue({ error: 'closed' });
  const { unmount } = render(<DatabaseSection />);
  await settle();
  expect(said('sv-database-space')).toBe('Reading…');
  unmount();
  api.getDatabaseSpace.mockResolvedValue(STATE);
  render(<DatabaseSection />).unmount();
  await settle();
  api.getDatabaseSpace.mockResolvedValue(unchecked(undefined));
  const stand = render(<DatabaseSection />);
  await settle();
  expect(said('sv-database-space')).toBe('Reading…');
  stand.unmount();
  Reflect.set(window, 'api', {});
  render(<DatabaseSection />);
  await settle();
  expect(button().disabled).toBe(true);
});
