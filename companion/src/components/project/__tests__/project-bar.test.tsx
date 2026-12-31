// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { describe, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

import { ProjectBar } from '../ProjectBar';

const mockDismissTo = jest.fn<(href: string) => void>();
let mockBar: { selected: readonly string[]; onTab: (name: string) => void };

jest.mock('expo-router', () => ({ router: { dismissTo: (href: string) => mockDismissTo(href) } }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ bottom: 0 }) }));
jest.mock('@/components/AppTabBar', () => ({
  AppTabBar: (props: typeof mockBar) => {
    mockBar = props;
    return null;
  },
}));

describe("the bar under a project's page", () => {
  it('is lit on Projects and goes back to the tab pressed', async () => {
    await act(async () => {
      createRoot().render(<ProjectBar />);
    });
    expect(mockBar.selected).toEqual(['projects']);
    mockBar.onTab('index');
    mockBar.onTab('roster');
    expect(mockDismissTo.mock.calls).toEqual([['/'], ['/roster']]);
  });
});
