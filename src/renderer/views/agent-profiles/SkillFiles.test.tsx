// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The files a skill brings: how many there are, each with its size, and a text asked for only when its file is opened.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';

import { must } from '../../../../testing/must';
import { SkillFiles } from './SkillFiles';

afterEach(cleanup);

async function toggle(summary: HTMLElement, isOpen = true): Promise<void> {
  const details = must(summary.closest('details'));
  await act(() => {
    details.open = isOpen;
    fireEvent(details, new Event('toggle'));
    return Promise.resolve();
  });
  await act(async () => {});
}

test('a skill with no file shows nothing', () => {
  const view = render(<SkillFiles files={[]} read={vi.fn()} />);
  expect(view.container).toBeEmptyDOMElement();
});

test('each file is named with its size and read only when it is opened, once', async () => {
  const read = vi.fn((path: string) => Promise.resolve({ text: `text of ${path}` }));
  render(
    <SkillFiles
      files={[
        { path: 'run.sh', size: 40 },
        { path: 'docs/long.md', size: 2400 },
      ]}
      read={read}
    />,
  );
  expect(screen.getByText('2 more files')).toBeInTheDocument();
  expect(screen.getByText('40 characters')).toBeInTheDocument();
  expect(screen.getByText('2k characters')).toBeInTheDocument();
  expect(read).not.toHaveBeenCalled();
  await toggle(screen.getByText('run.sh'));
  await toggle(screen.getByText('run.sh'), false);
  await toggle(screen.getByText('run.sh'));
  expect(read.mock.calls).toEqual([['run.sh']]);
  expect(screen.getByText('text of run.sh')).toBeInTheDocument();
});

test('a file that is refused or cannot be read says why', async () => {
  const read = vi.fn().mockResolvedValueOnce({ error: 'No such file' }).mockRejectedValueOnce(new Error('channel closed'));
  render(
    <SkillFiles
      files={[
        { path: 'a.txt', size: 1 },
        { path: 'b.txt', size: 1 },
      ]}
      read={read}
    />,
  );
  await toggle(screen.getByText('a.txt'));
  await toggle(screen.getByText('b.txt'));
  expect(screen.getByText('No such file')).toBeInTheDocument();
  expect(screen.getByText('channel closed')).toBeInTheDocument();
});
