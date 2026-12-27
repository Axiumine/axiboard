// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a part of a merge request's page shows while it is read, when it could not be, and when it was cut short.
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { emptyPartOf } from './model';
import type { Part } from './model';
import { PartShell } from './PartShell';

const part = (extra: Partial<Part<string[]>> = {}): Part<string[]> => ({ ...emptyPartOf<string[]>(), ...extra });

test('says it is reading until there is something, and why there is nothing', () => {
  const retry = vi.fn();
  const { container, rerender } = render(
    <PartShell part={part()} what="commits" retry={retry}>
      {(data) => <b>{data.length}</b>}
    </PartShell>,
  );
  expect(container.textContent).toBe('Reading commits…');
  rerender(
    <PartShell part={part({ error: 'Gone' })} what="commits" retry={retry}>
      {(data) => <b>{data.length}</b>}
    </PartShell>,
  );
  expect(container.querySelector('.git-empty-title')?.textContent).toBe('Could not read the commits');
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(retry).toHaveBeenCalled();
});

test('draws what was read, says when it was cut short and offers the rest, and keeps an error of a second read', () => {
  const more = vi.fn();
  const { container, rerender } = render(
    <PartShell part={part({ data: ['a'], truncated: true })} what="commits" retry={() => {}} more={more}>
      {(data) => <b>{data.length}</b>}
    </PartShell>,
  );
  expect(container.querySelector('b')?.textContent).toBe('1');
  expect(container.textContent).toContain('Only the first commits are shown.');
  fireEvent.click(screen.getByRole('button', { name: 'Open all on GitLab' }));
  expect(more).toHaveBeenCalled();
  rerender(
    <PartShell part={part({ data: ['a'], truncated: true })} what="commits" retry={() => {}}>
      {(data) => <b>{data.length}</b>}
    </PartShell>,
  );
  expect(screen.queryByRole('button', { name: 'Open all on GitLab' })).toBeNull();
  rerender(
    <PartShell part={part({ data: [], error: 'Slow' })} what="commits" retry={() => {}}>
      {(data) => <b>{data.length}</b>}
    </PartShell>,
  );
  expect(container.querySelector('.is-error')?.textContent).toBe('Slow');
  expect(container.textContent).not.toContain('Only the first');
});
