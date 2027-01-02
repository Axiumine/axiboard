// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import '@/overview/testing/native';

import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClientProvider } from '@tanstack/react-query';

import { computer } from '@/overview/testing/fake-connection';
import { newScreen } from '@/overview/testing/screen';
import { queryClient } from '@/remote/query';
import { PlansList } from '../PlansList';

// The plans of the Files page: the filters of the desktop, and a search that looks inside them.

const mockPrefs: Record<string, unknown> = {};
jest.mock('@/store/prefs', () => ({
  loadPrefs: () => mockPrefs,
  savePrefs: (patch: Record<string, unknown>) => Object.assign(mockPrefs, patch),
}));
jest.mock('@/layout/shown', () => ({ useShown: () => true }));

const NOW = Date.parse('2027-01-09T12:00:00Z');
const daysAgo = (days: number) => new Date(NOW - days * 86_400_000).toISOString();
const plans = [
  { filename: 'maps.md', title: 'Offline maps', modified: daysAgo(0), projectId: 'trail', projectName: 'Trail', projectPath: '/w/trail', sessionId: 's1' },
  { filename: 'form.md', title: 'Order form', modified: daysAgo(40), projectId: 'bakery', projectName: 'Bakery', projectPath: '/w/bakery', sessionId: 's2', archived: true },
  { filename: 'loose.md', dir: '/other/plans', title: 'Loose ends', modified: daysAgo(3) },
];

let screen: ReturnType<typeof newScreen>;
const draw = async (query = '') => {
  await screen.draw(
    <QueryClientProvider client={queryClient}>
      <PlansList query={query} />
    </QueryClientProvider>,
  );
  await screen.pass(300);
  // The search is asked for once the typing has paused, and then answered.
  await screen.pass(0);
};
const shown = () => plans.map(({ title }) => title).filter((title) => screen.has(title));
const choose = async (chip: string, option: string) => {
  await screen.tap(chip);
  await screen.tap(option);
};

beforeEach(() => {
  jest.useFakeTimers({ now: NOW });
  for (const key of Object.keys(mockPrefs)) delete mockPrefs[key];
  computer.reset();
  computer.answers({ 'get-plans': () => plans, search: () => [] });
  computer.offers('get-plans', 'search');
  screen = newScreen();
});

afterEach(async () => {
  await screen.clear();
  await act(async () => {
    queryClient.clear();
  });
  jest.useRealTimers();
});

describe('the filters', () => {
  it('narrow by folder, by date and by session, together, until they are cleared', async () => {
    await draw();
    expect(shown()).toHaveLength(3);
    await choose('Any time', 'Last 7 days');
    expect(shown()).toEqual(['Offline maps', 'Loose ends']);
    await choose('Any session', 'No session found');
    expect(shown()).toEqual(['Loose ends']);
    await choose('All folders', 'w/trail');
    expect(shown()).toEqual([]);
    expect(screen.has('No plan matches these filters.')).toBe(true);
    // Over the list, and under the words that say why it is empty.
    await screen.tap('Clear filters', 1);
    expect(shown()).toHaveLength(3);
    expect(screen.has('Clear filters')).toBe(false);
  });

  it('are kept, but for a project or a folder that has no plan any more', async () => {
    Object.assign(mockPrefs, { 'plans.filter.date': 'older', 'plans.filter.project': 'gone' });
    await draw();
    expect(shown()).toEqual(['Order form']);
    expect(screen.has('All projects')).toBe(true);
  });
});

describe('the search', () => {
  it('finds a plan by its name at once, and by its text when the computer has answered', async () => {
    computer.answers({ search: (type: string, text: string) => (type === 'plan' && text === 'tiles' ? [{ id: '/other/plans/loose.md', snippet: '' }] : []) });
    await draw('order');
    expect(shown()).toEqual(['Order form']);
    await draw('tiles');
    expect(shown()).toEqual(['Loose ends']);
    expect(computer.callsOf('search')).toEqual([
      ['plan', 'order', false],
      ['plan', 'tiles', false],
    ]);
  });

  it('asks nothing of a computer that cannot search', async () => {
    computer.offers('get-plans');
    await draw('tiles');
    expect(shown()).toEqual([]);
    expect(screen.has('No plans match.')).toBe(true);
    expect(computer.callsOf('search')).toEqual([]);
  });
});
