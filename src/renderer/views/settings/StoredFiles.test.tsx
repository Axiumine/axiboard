// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The files of a model: their size, their path, and the button that shows each one in the file manager of the system.
import { act, fireEvent, render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { partly } from '../../../../testing/stand-in';
import { StoredFiles } from './StoredFiles';

const revealFile = vi.fn<(path?: unknown) => Promise<{ ok?: boolean; error?: string } | null>>(() => Promise.resolve({ ok: true }));
const FILES = [
  { path: '/data/engine.gguf', bytes: 2_186_000_000 },
  { path: '/data/detector.gguf', bytes: 1_241_056 },
];

function show(platform: NodeJS.Platform, files = FILES) {
  window.api = partly<typeof window.api>({ platform, revealFile });
  render(<StoredFiles files={files} />);
}
const press = (name: string) =>
  act(async () => {
    fireEvent.click(screen.getByRole('button', { name }));
    await Promise.resolve();
  });

test.each([
  ['darwin', 'Show in Finder'],
  ['win32', 'Show in Explorer'],
  ['linux', 'Show in folder'],
] as const)('on %s each file is shown where it is: %s', async (platform, label) => {
  show(platform);
  expect(screen.getAllByRole('listitem').map((file) => file.textContent)).toEqual(['2.2 GB/data/engine.gguf', '1 MB/data/detector.gguf']);
  expect(screen.getByRole('button', { name: `${label}: /data/engine.gguf` })).toHaveAttribute('title', label);
  await press(`${label}: /data/detector.gguf`);
  expect(revealFile).toHaveBeenLastCalledWith('/data/detector.gguf');
  expect(screen.queryByRole('alert')).toBeNull();
});

test('a file that went meanwhile is told, until one is shown', async () => {
  show('darwin');
  revealFile.mockResolvedValueOnce({ error: 'The file is not there any more' });
  await press('Show in Finder: /data/engine.gguf');
  expect(screen.getByRole('alert')).toHaveTextContent('The file is not there any more');
  revealFile.mockResolvedValueOnce(null);
  await press('Show in Finder: /data/engine.gguf');
  expect(screen.queryByRole('alert')).toBeNull();
});

test('with no file there is nothing', () => {
  show('darwin', []);
  expect(screen.queryByRole('list')).toBeNull();
});
