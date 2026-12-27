// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sections of a sidebar: a title with its gear, people, labels, a milestone.
import { fireEvent, render } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { Labels, MilestoneLine, People, Section } from './side';
import { must } from '../../../../../testing/must';

test('a section has its title, what it holds and, for those who may edit it, a gear that passes its button on', () => {
  const edit = vi.fn();
  const { container, rerender } = render(
    <Section title="Labels" onEdit={edit}>
      <i>inside</i>
    </Section>,
  );
  expect(container.querySelector('section')?.getAttribute('data-side')).toBe('labels');
  expect(container.querySelector('.pr-side-body')?.textContent).toBe('inside');
  const gear = must(container.querySelector<HTMLButtonElement>('.pr-side-edit'));
  fireEvent.click(gear);
  expect(edit).toHaveBeenCalledWith(gear);
  rerender(
    <Section title="Labels" onEdit={null}>
      <i>inside</i>
    </Section>,
  );
  expect(container.querySelector('.pr-side-edit')).toBeNull();
});

test('people, labels and a milestone say when there are none', () => {
  const none = render(
    <>
      <People people={[]} />
      <Labels labels={[]} />
      <MilestoneLine milestone={null} />
    </>,
  );
  expect(none.container.textContent).toBe('No oneNone yetNo milestone');
  none.unmount();
  const some = render(
    <>
      <People people={[{ login: 'ann', avatar: null }]} />
      <Labels labels={[{ name: 'bug', color: 'ff0000' }]} />
      <MilestoneLine milestone={{ title: 'v1' }} />
    </>,
  );
  expect(some.container.querySelector('.pr-side-person')?.textContent).toContain('ann');
  expect(some.container.querySelector('.pr-label')?.textContent).toBe('bug');
  expect(some.container.querySelector('.iss-milestone')?.textContent).toBe('v1');
});
