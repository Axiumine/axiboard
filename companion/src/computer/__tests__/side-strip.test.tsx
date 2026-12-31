// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { beforeEach, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

import { SideStrip } from '../SideStrip';

jest.mock('@/components/AppTabBar', () => ({
  useAppTabs: () => ['projects', 'index', 'plans', 'opened', 'stats', 'processes', 'notifications', 'settings'].map((name) => ({ name, label: name, icon: 'list-outline' })),
}));
jest.mock('@/tabs/useTabNumbers', () => ({ useTabNumbers: () => ({ processes: '19%', index: '13' }) }));
jest.mock('@/components/NumberIcon', () => ({ NumberIcon: () => null }));
jest.mock('../NotificationsBubble', () => ({ NotificationsBubble: () => null }));
jest.mock('../SideComputer', () => ({ SideComputer: () => null }));
jest.mock('@/store/connection', () => ({ useCapability: () => true }));
jest.mock('expo-router', () => ({ router: { push: (href: string) => mockPush(href) } }));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));

const mockPush = jest.fn<(href: string) => void>();
type Fiber = { memoizedProps?: { onPress?: () => void }; return: Fiber | null };
const onTab = jest.fn<(name: string) => void>();
let renderer: ReturnType<typeof createRoot>;
const tabs = () => renderer.container.queryAll((node) => node.props.accessibilityRole === 'tab');

async function press(label: string) {
  let fiber = (tabs().find((node) => node.props.accessibilityLabel === label)?.unstable_fiber ?? null) as Fiber | null;
  while (fiber && !fiber.memoizedProps?.onPress) fiber = fiber.return;
  await act(async () => {
    fiber?.memoizedProps?.onPress?.();
  });
}

beforeEach(async () => {
  onTab.mockClear();
  renderer = createRoot();
  await act(async () => {
    renderer.render(<SideStrip side="projects" main="stats" onTab={onTab} bottomInset={0} />);
  });
});

it('has one row in the desktop order, Terminals first after the divider, lit while it shows', () => {
  expect(tabs().map((node) => node.props.accessibilityLabel)).toEqual(['projects', 'Agents', 'opened', 'plans', 'index', 'processes', 'stats', 'notifications', 'settings']);
  expect(
    tabs()
      .filter((node) => (node.props.accessibilityState as { selected: boolean }).selected)
      .map((node) => node.props.accessibilityLabel),
  ).toEqual(['projects', 'stats']);
});

it('opens what is pressed, Agents as a screen', async () => {
  await press('processes');
  await press('plans');
  // Off a computer Notifications is a page like the others.
  await press('notifications');
  await press('Agents');
  expect(onTab.mock.calls).toEqual([['processes'], ['plans'], ['notifications']]);
  expect(mockPush).toHaveBeenCalledWith('/agents');
});
