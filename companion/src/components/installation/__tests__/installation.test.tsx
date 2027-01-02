// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Application › Installation on the phone and in Axiboard Remote: the computer checks only once the section is opened, a
// part at a time, the commands are to copy, and a computer from before has no such section.
import { act } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

import { pressText, textsOf } from '@/activity/testing/press';
import { queryClient } from '@/remote/query';
import type { InstallationRow } from '@axiboard/shared/installation';
import { InstallationSection } from '../InstallationSection';

type Answer = (row: InstallationRow | { error: string }) => void;
const PARTS = [
  { id: 'gh', label: 'GitHub CLI (gh)' },
  { id: 'git-mq', label: 'Merge queue (git-mq)' },
];
const GH: InstallationRow = { id: 'gh', label: 'GitHub CLI (gh)', state: 'fix', version: '2.94.0', source: 'app', text: 'Not signed in.', command: 'gh auth login' };
const GIT_MQ: InstallationRow = { id: 'git-mq', label: 'Merge queue (git-mq)', state: 'ok', version: '0.4.0', text: 'The merge queue can run.' };

const mockRequest = jest.fn<(method: string, params?: unknown[]) => Promise<unknown>>();
const mockCopy = jest.fn<(text: string) => Promise<boolean>>();
let mockSupported = true;
const mockPush = jest.fn();

jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('@/layout/bottomInset', () => ({ useWindowInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('expo-router', () => ({ router: { push: (to: unknown) => mockPush(to) } }));
jest.mock('expo-clipboard', () => ({ setStringAsync: (text: string) => mockCopy(text) }));
jest.mock('@/store/connection', () => ({
  request: (method: string, params?: unknown[]) => mockRequest(method, params),
  useCapability: () => mockSupported,
  useConnection: (select: (state: unknown) => unknown) => select({ status: { state: 'online' } }),
}));

let answers: Map<string, Answer>;
let parts: () => Promise<unknown>;
let renderer: ReturnType<typeof createRoot>;
const texts = () => textsOf(renderer);
const settle = () =>
  act(async () => {
    await new Promise((resolve) => {
      setTimeout(resolve, 5);
    });
  });
async function show() {
  renderer = createRoot();
  await act(async () => {
    renderer.render(
      <QueryClientProvider client={queryClient}>
        <InstallationSection />
      </QueryClientProvider>,
    );
  });
}
async function press(label: string) {
  expect(await pressText(renderer, label)).toBe(true);
  await settle();
}
async function tell(id: string, row: InstallationRow | { error: string }) {
  await act(async () => {
    answers.get(id)?.(row);
  });
  await settle();
}

beforeEach(() => {
  jest.clearAllMocks();
  mockSupported = true;
  answers = new Map();
  parts = () => Promise.resolve(PARTS);
  mockCopy.mockResolvedValue(true);
  mockRequest.mockImplementation((method, params) =>
    method === 'get-installation-parts'
      ? parts()
      : new Promise((resolve) => {
          answers.set(String(params?.[0]), resolve);
        }),
  );
});
afterEach(async () => {
  await act(async () => {
    renderer.unmount();
  });
  queryClient.clear();
});

describe('the log of the computer', () => {
  it('opens on a screen of its own, without a check', async () => {
    await show();
    await press('Show the log');
    expect(mockPush).toHaveBeenCalledWith('/computer-log');
    expect(mockRequest).not.toHaveBeenCalled();
  });
});

describe("the check of the computer's installation", () => {
  it('is not there on a computer that cannot check itself', async () => {
    mockSupported = false;
    await show();
    expect(texts()).toEqual([]);
  });

  it('asks the computer nothing until it is opened, then shows each part as it answers', async () => {
    await show();
    expect(mockRequest).not.toHaveBeenCalled();
    await press('Check');
    expect(mockRequest.mock.calls).toEqual([
      ['get-installation-parts', []],
      ['check-installation-part', ['gh']],
      ['check-installation-part', ['git-mq']],
    ]);
    expect(texts()).toContain('Checking… 0 of 2.');
    await tell('git-mq', GIT_MQ);
    expect(texts()).toEqual(expect.arrayContaining(['Checking… 1 of 2.', 'Merge queue (git-mq)', 'In order', '0.4.0', 'The merge queue can run.']));
    await tell('gh', GH);
    expect(texts()).toEqual(expect.arrayContaining(['1 thing needs attention: GitHub CLI (gh).', 'Needs attention', '2.94.0, comes with Axiboard', 'Not signed in.']));
  });

  it('copies a command, and runs none', async () => {
    await show();
    await press('Check');
    await tell('gh', GH);
    const asked = mockRequest.mock.calls.length;
    await press('Copy');
    expect(mockCopy.mock.calls).toEqual([['gh auth login']]);
    expect(texts()).toContain('Copied');
    expect(mockRequest).toHaveBeenCalledTimes(asked);
  });

  it('checks again when asked, and keeps what was said until then', async () => {
    await show();
    await press('Check');
    await tell('gh', GH);
    await tell('git-mq', GIT_MQ);
    await press('Check again');
    expect(texts()).toEqual(expect.arrayContaining(['Not signed in.', 'Checking… 0 of 2.']));
    await tell('gh', { ...GH, state: 'ok', text: 'Signed in.' });
    await tell('git-mq', GIT_MQ);
    expect(texts()).toContain('Everything is in order.');
  });

  it('says why something could not be checked', async () => {
    await show();
    await press('Check');
    await tell('gh', { error: 'Closing.' });
    await tell('git-mq', GIT_MQ);
    expect(texts()).toEqual(expect.arrayContaining(['Not everything could be checked. Closing.', 'Not checked', 'In order']));
    parts = () => Promise.resolve({ error: 'Gone.' });
    queryClient.clear();
    await press('Check again');
    expect(texts()).toContain('Not everything could be checked. Gone.');
  });
});
