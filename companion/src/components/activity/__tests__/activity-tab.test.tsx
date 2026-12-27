// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

import { overview, project } from '@/activity/testing/fixtures';
import { pressText, textsOf as texts } from '@/activity/testing/press';
import { useProjectUiStore } from '@/projects/ui-store';
import { ActivityTab } from '@/components/project/tabs/ActivityTab';

let mockSupported = true;
let mockQuery: Record<string, unknown> = {};
jest.mock('@/activity/queries', () => ({
  useActivitySupported: () => mockSupported,
  useMemoryUpdates: () => false,
  useActivity: () => mockQuery,
  useTimeline: () => ({ data: undefined, isLoading: false, hasNextPage: false, isFetchingNextPage: false, fetchNextPage: jest.fn() }),
  useActionSearch: () => ({ data: undefined, isLoading: false, hasNextPage: false, isFetchingNextPage: false, fetchNextPage: jest.fn() }),
  reviewActivity: jest.fn(),
}));
jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('@/layout/bottomInset', () => ({ useWindowInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('@/projects/open-session', () => ({ useOpenSession: () => jest.fn() }));

const mounted: ReturnType<typeof createRoot>[] = [];

async function show() {
  const renderer = createRoot();
  mounted.push(renderer);
  await act(async () => {
    renderer.render(<ActivityTab project={project()} />);
  });
  return renderer;
}

afterEach(async () => {
  await act(async () => {
    for (const renderer of mounted.splice(0)) renderer.unmount();
  });
});

beforeEach(() => {
  mockSupported = true;
  mockQuery = { data: overview(), isLoading: false, isError: false, error: null, refetch: jest.fn() };
  useProjectUiStore.setState({ byProject: {} });
});

describe('the Activity tab', () => {
  it('says to update Axiboard when the computer does not have it', async () => {
    mockSupported = false;
    expect(texts(await show())).toEqual(['The computer does not offer the Activity tab. Update Axiboard on it.']);
  });

  it('shows the totals, the tools and the commands of the period, on the overview', async () => {
    const all = texts(await show());
    expect(all).toEqual(expect.arrayContaining(['Totals', 'Sessions', 'Actions', '40', 'Errors', 'API cost', '$1.50', 'Tools used most', 'Bash', '25', 'Commands that come back', 'npm test']));
    expect(all).toEqual(expect.arrayContaining(['Tokens and cost', 'By week', 'Week of 2 Mar']));
  });

  it('opens on 30 days, and keeps the period and the view the user picks', async () => {
    const renderer = await show();
    expect(useProjectUiStore.getState().get('p1').activityPeriod).toBeUndefined();
    expect(await pressText(renderer, '7 days')).toBe(true);
    expect(await pressText(renderer, 'Sessions')).toBe(true);
    expect(useProjectUiStore.getState().get('p1')).toEqual(expect.objectContaining({ activityPeriod: '7', activityView: 'sessions' }));
    expect(texts(renderer)).toEqual(expect.arrayContaining(['Fix the importer', 'Write the docs']));
  });

  it('takes a tap on a signal to the search of its actions, and back to every action', async () => {
    const renderer = await show();
    expect(await pressText(renderer, 'npm test')).toBe(true);
    expect(useProjectUiStore.getState().get('p1')).toEqual(expect.objectContaining({ activityView: 'search', activitySignal: { kind: 'repeated-command', subject: 'npm test' } }));
    expect(texts(renderer)).toContain('Signal: npm test');
    expect(await pressText(renderer, 'Show every action')).toBe(true);
    expect(useProjectUiStore.getState().get('p1').activitySignal).toBeNull();
    expect(texts(renderer)).not.toContain('Signal: npm test');
  });

  it('says how far the past is read while there is still some to read', async () => {
    mockQuery = { ...mockQuery, data: overview({ progress: { done: 12, total: 340 } }) };
    expect(texts(await show())).toContain('Reading past sessions: 12 of 340 transcripts');
  });

  it('leaves the signals and the reviews out when the review is off, and the tokens when the cost is off', async () => {
    mockQuery = { ...mockQuery, data: overview({ settings: { index: true, cost: false, output: true, view: true, review: false } }) };
    const all = texts(await show());
    expect(all).not.toContain('Signals');
    expect(all).not.toContain('Tokens and cost');
    expect(all).not.toContain('API cost');
  });

  it('says that it is turned off when the project turned the tab off, instead of showing numbers', async () => {
    mockQuery = { ...mockQuery, data: overview({ settings: { index: true, cost: true, output: true, view: false, review: true } }) };
    const all = texts(await show());
    expect(all.join(' ')).toMatch(/Activity tab is turned off/);
    expect(all).not.toContain('Totals');
  });

  it('shows the error of the computer when the read fails and there is nothing to show', async () => {
    mockQuery = { data: undefined, isLoading: false, isError: true, error: new Error('There is no such project.'), refetch: jest.fn() };
    expect(texts(await show())).toContain('There is no such project.');
  });
});
