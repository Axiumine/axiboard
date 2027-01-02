// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import '@/overview/testing/native';

import { act } from 'react';
import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';
import { QueryClientProvider } from '@tanstack/react-query';

import { computer } from '@/overview/testing/fake-connection';
import { projectOf } from '@/overview/testing/page';
import { newScreen } from '@/overview/testing/screen';
import type { Project } from '@/projects/model';
import { queryClient } from '@/remote/query';
import { ProjectActions } from '../ProjectActions';

// Until when a project is snoozed: a choice of the list, or a time that is written.

// In the time of the computer that runs the test, as the field is.
const NOW = new Date(2027, 0, 9, 10, 20).getTime();

let screen: ReturnType<typeof newScreen>;
const draw = (more: Partial<Project> = {}) =>
  screen.draw(
    <QueryClientProvider client={queryClient}>
      <ProjectActions project={{ ...projectOf(), name: 'Web', ...more }} now={NOW} onClose={() => {}} />
    </QueryClientProvider>,
  );
const field = () => {
  const found = screen.all(({ type }) => type === 'TextInput').at(-1);
  if (!found) throw new Error('No field is open');
  return found;
};
/** The dialog is on screen, which a test's Modal does not say by itself. */
const shown = () =>
  act(async () => {
    for (const { props } of screen.all(({ props }) => typeof props.onShow === 'function')) (props.onShow as () => void)();
  });
const write = (text: string) =>
  act(async () => {
    (field().props.onChangeText as (value: string) => void)(text);
  });

beforeEach(() => {
  jest.useFakeTimers({ now: NOW });
  computer.reset();
  computer.answers({ 'update-project': () => ({ ok: true }) });
  screen = newScreen();
});

afterEach(async () => {
  await screen.clear();
  await act(async () => {
    queryClient.clear();
  });
  jest.useRealTimers();
});

it('snoozes until the time that is written, from the next full hour on', async () => {
  await draw();
  await screen.tap('Snooze…');
  await screen.tap('Pick a time…');
  expect(screen.has('Snooze Web')).toBe(true);
  await shown();
  expect(field().props.value).toBe('2027-01-09 11:00');
  await write('2027-02-01 08:30');
  await screen.tap('Snooze');
  expect(computer.callsOf('update-project')).toEqual([['p', { snoozedUntil: new Date(2027, 1, 1, 8, 30).toISOString() }]]);
});

it('takes no time that has gone by, and none that is not one', async () => {
  await draw();
  await screen.tap('Snooze…');
  await screen.tap('Pick a time…');
  for (const text of ['2027-01-09 10:00', 'tomorrow']) {
    await write(text);
    expect(screen.can('Snooze')).toBe(false);
  }
});

it('still takes a choice of the list', async () => {
  await draw();
  await screen.tap('Snooze…');
  await screen.tap('In 1 hour');
  const [[id, change]] = computer.callsOf('update-project') as [string, { snoozedUntil: string }][];
  expect(id).toBe('p');
  // From when the list was shown, some taps ago.
  expect(Math.round((Date.parse(change.snoozedUntil) - NOW) / 60_000)).toBe(60);
});

it('snoozes again a project that is snoozed', async () => {
  await draw({ snoozedUntil: new Date(NOW + 60_000).toISOString() });
  expect(screen.has('Wake now')).toBe(true);
  await screen.tap('Snooze again…');
  expect(screen.has('Pick a time…')).toBe(true);
});
