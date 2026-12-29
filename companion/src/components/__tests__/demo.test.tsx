// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act, type ReactElement } from 'react';
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

import { pressText, textsOf } from '@/activity/testing/press';
import { DemoBar } from '../demo/DemoBar';
import { DemoSettings } from '../demo/DemoSettings';
import { TryDemo } from '../demo/TryDemo';

// The ways into the demo and out of it.

const mockStartDemo = jest.fn();
const mockLeaveDemo = jest.fn();
const mockReplace = jest.fn();
let mockState: any;

jest.mock('expo-router', () => ({ router: { replace: (to: string) => mockReplace(to), push: () => {} } }));
jest.mock('@/store/switch-computer', () => ({ leaveScreens: () => {} }));
jest.mock('@/store/connection', () => ({
  useConnection: Object.assign((select: (state: any) => unknown) => select(mockState), { getState: () => ({ startDemo: mockStartDemo, leaveDemo: mockLeaveDemo }) }),
}));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('@/components/DonateBox', () => ({ DonateBox: () => null }));
jest.mock('@/tabs/useTabNumbers', () => ({ APP_VERSION: '1.2.3' }));

const mounted: ReturnType<typeof createRoot>[] = [];
async function show(element: ReactElement) {
  const renderer = createRoot();
  mounted.push(renderer);
  await act(async () => {
    renderer.render(element);
  });
  return renderer;
}

afterEach(async () => {
  await act(async () => {
    for (const renderer of mounted.splice(0)) renderer.unmount();
  });
  jest.clearAllMocks();
});

describe('the demo', () => {
  it('is offered to an app with no computer, and opens', async () => {
    mockState = { loaded: true, desktop: null, desktops: [] };
    const renderer = await show(<TryDemo />);
    expect(await pressText(renderer, 'Try the demo')).toBe(true);
    expect(mockStartDemo).toHaveBeenCalledTimes(1);
    expect(mockReplace).toHaveBeenCalledWith('/');
  });

  it('is not offered beside a paired computer', async () => {
    mockState = { loaded: true, desktop: null, desktops: [{ deviceId: 'a' }] };
    expect(textsOf(await show(<TryDemo />))).toEqual([]);
  });

  it.each([
    ['the bar under the screens', <DemoBar key="bar" />],
    ['Settings', <DemoSettings key="settings" />],
  ])('is left from %s', async (_, element) => {
    const renderer = await show(element);
    expect(await pressText(renderer, 'Leave demo')).toBe(true);
    expect(mockLeaveDemo).toHaveBeenCalledTimes(1);
    expect(mockReplace).toHaveBeenCalledWith('/pair');
  });
});
