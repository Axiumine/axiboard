// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { pressLabel, textsOf } from '@/activity/testing/press';
import { show, unmountAll } from '@/agents/testing/desktop';
import type { QuotaGroup } from '@/usage/quotas';
import { HeaderFigures } from '../HeaderFigures';

// The Task Manager and Stats in the thin line under every title, with the computer's figures and the quotas'.

const GB = 2 ** 30;
const mockPush = jest.fn();
const mockRequest = jest.fn((..._asked: unknown[]) => Promise.resolve({ platform: 'darwin', totalMemBytes: 32 * GB, usedMemBytes: 24 * GB, cpuPercent: 34, app: { rssBytes: GB }, owners: [], disks: [{ name: 'System', totalBytes: 100 * GB, freeBytes: 40 * GB }] }));
let mockState = 'online';
let mockMeasures = true;
let mockInBar = false;
let mockShown = true;
let mockWidth = 384;
let mockQuotas: QuotaGroup[] = [];
const mockAsked = jest.fn();
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: ({ name }: { name: string }) => jest.requireActual<typeof import('react')>('react').createElement('icon', { accessibilityLabel: name }) }));
jest.mock('expo-router', () => ({ router: { push: (page: string) => mockPush(page) } }));
jest.mock('@/computer/StatusBar', () => ({ useStatusBarShown: () => mockInBar }));
jest.mock('@/layout/shown', () => ({ useShown: () => mockShown }));
jest.mock('@/layout/size', () => ({ useAreaWidth: () => mockWidth }));
jest.mock('@/store/connection', () => ({
  request: (...asked: unknown[]) => mockRequest(...asked),
  useCapability: () => mockMeasures,
  useConnection: (pick: (state: object) => unknown) => pick({ status: { state: mockState } }),
}));
jest.mock('@/usage/useQuotas', () => ({
  useQuotas: (shown: boolean) => {
    mockAsked(shown);
    return mockQuotas;
  },
}));

const icons = (screen: Awaited<ReturnType<typeof show>>) => screen.container.queryAll((node) => /-outline$/.test(String(node.props.accessibilityLabel))).length;
const row = (short: string, percent: number) => ({ short, percent, level: 'low' as const, line: '' });

beforeEach(() => {
  mockPush.mockClear();
  mockRequest.mockClear();
  mockState = 'online';
  mockMeasures = true;
  mockInBar = false;
  mockShown = true;
  mockWidth = 384;
  mockQuotas = [{ cli: 'Claude', account: null, rows: [row('Week', 4)] }];
});
afterEach(unmountAll);

describe('the figures under a title', () => {
  it('are the computer and the quotas, and each side opens its page', async () => {
    const screen = await show(<HeaderFigures />);
    expect(textsOf(screen)).toEqual(['34%', '25%', '40%', 'w', '96%']);
    expect(await pressLabel(screen, 'Task Manager. CPU 34% in use. RAM 25% free. Disk 40% free')).toBe(true);
    expect(await pressLabel(screen, 'Stats. Claude, 96% left of the week')).toBe(true);
    expect(mockPush.mock.calls).toEqual([['/processes'], ['/stats']]);
  });

  it('keep the two pages in reach, by their icons, with no figure to show', async () => {
    mockState = 'offline';
    mockQuotas = [];
    const screen = await show(<HeaderFigures />);
    expect(textsOf(screen)).toEqual([]);
    expect(icons(screen)).toBe(2);
    expect(await pressLabel(screen, 'Task Manager')).toBe(true);
    expect(await pressLabel(screen, 'Stats')).toBe(true);
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('are Stats alone for a computer with no Task Manager', async () => {
    mockMeasures = false;
    const screen = await show(<HeaderFigures />);
    expect(await pressLabel(screen, 'Task Manager')).toBe(false);
    expect(textsOf(screen)).toEqual(['w', '96%']);
  });

  it('say the week with a w and the 5 hours with an h, with no percent sign where a phone has no room for it', async () => {
    mockQuotas = [
      { cli: 'Claude', account: null, rows: [row('5h', 10), row('Week', 4)] },
      { cli: 'Codex', account: null, rows: [row('5h', 20), row('1wk', 12)] },
    ];
    expect(textsOf(await show(<HeaderFigures />))).toEqual(['34', '25', '40', 'w', '96', 'h', '90', 'w', '88', 'h', '80']);
    mockWidth = 700;
    expect(textsOf(await show(<HeaderFigures />))).toEqual(['34%', '25%', '40%', 'w', '96%', 'h', '90%', 'w', '88%', 'h', '80%']);
  });

  it('are not asked for on a page that is not on screen', async () => {
    mockShown = false;
    await show(<HeaderFigures />);
    expect(mockRequest).not.toHaveBeenCalled();
    expect(mockAsked).toHaveBeenLastCalledWith(false);
  });

  it('are left to the status bar where there is one', async () => {
    mockInBar = true;
    expect(textsOf(await show(<HeaderFigures />))).toEqual([]);
    expect(mockRequest).not.toHaveBeenCalled();
  });
});
