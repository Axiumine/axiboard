// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act, type ReactElement } from 'react';
import { describe, expect, it, jest } from '@jest/globals';
import { Alert } from 'react-native';
import { createRoot } from 'test-renderer';

import { textsOf } from '@/activity/testing/press';
import PairScreen from '../../app/pair';
import { confirmForget } from '../settings/Computers';

// What the screens that pair and forget say: a computer is Axiboard's desktop app or Axiboard Server.

/** The link the app was opened with, if any. */
let mockLink: { d?: string } = {};
jest.mock('expo-camera', () => ({ CameraView: () => null, useCameraPermissions: () => [{ granted: false }, () => Promise.resolve()] }));
jest.mock('expo-router', () => ({ router: { replace: () => {}, push: () => {} }, useLocalSearchParams: () => mockLink }));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('@/components/demo/TryDemo', () => ({ TryDemo: () => null }));
jest.mock('@/components/RoutePicker', () => ({ RoutePicker: () => null }));
jest.mock('@/components/Sheet', () => ({ Sheet: () => null }));
jest.mock('@/components/TextPrompt', () => ({ TextPrompt: () => null }));
jest.mock('@/remote/pairing', () => ({ parsePairingLink: () => ({ desktopName: 'Test Server', routes: {} }), pastedLink: () => '' }));
jest.mock('@/store/connection', () => ({ useCapability: () => false, useConnection: () => () => {} }));
jest.mock('@/store/switch-computer', () => ({ canLeaveComputer: () => Promise.resolve(true), leaveScreens: () => {}, forgetComputer: () => Promise.resolve(), switchComputer: () => {} }));

async function show(element: ReactElement) {
  const renderer = createRoot();
  await act(async () => renderer.render(element));
  return renderer;
}

describe('the pairing screens', () => {
  it('say how to show the code in the desktop app and in Axiboard Server', async () => {
    const text = textsOf(await show(<PairScreen />)).join('\n');
    expect(text).toContain("turn on the Mobile app access switch in Axiboard's sidebar");
    expect(text).toContain('In Axiboard Server, open Phone access: t turns it on, and a shows the code.');
  });

  it('ask to pair with words that fit both', async () => {
    mockLink = { d: 'x' };
    expect(textsOf(await show(<PairScreen />)).join('\n')).toContain('while phone access is on there.');
  });

  it('say how to remove the phone from a computer of either kind', () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    confirmForget({ name: 'Test Server', deviceId: 'd1' } as Parameters<typeof confirmForget>[0]);
    expect(alert.mock.calls[0][1]).toContain('in Axiboard Server, Phone access, then x on the device');
    alert.mockRestore();
  });
});
