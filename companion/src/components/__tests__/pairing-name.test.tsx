// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { Platform } from 'react-native';
import { createRoot } from 'test-renderer';

import PairScreen from '../../app/pair';

// The name a phone proposes for itself when it pairs: its model's, which the user may change.

jest.mock('expo-camera', () => ({ CameraView: () => null, useCameraPermissions: () => [{ granted: false }, () => Promise.resolve()] }));
jest.mock('expo-router', () => ({ router: { replace: () => {}, push: () => {} }, useLocalSearchParams: () => ({ d: 'x' }) }));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('@/components/demo/TryDemo', () => ({ TryDemo: () => null }));
jest.mock('@/components/RoutePicker', () => ({ RoutePicker: () => null }));
jest.mock('@/remote/pairing', () => ({ parsePairingLink: () => ({ desktopName: 'Test Server', routes: {} }), pastedLink: () => '' }));
jest.mock('@/store/connection', () => ({ useCapability: () => false, useConnection: () => () => {} }));
jest.mock('@/store/switch-computer', () => ({ canLeaveComputer: () => Promise.resolve(true), leaveScreens: () => {} }));

async function proposed(): Promise<unknown> {
  const renderer = createRoot();
  await act(async () => renderer.render(<PairScreen />));
  const [field] = renderer.container.queryAll((node) => node.type === 'TextInput');
  const value = field?.props.value;
  await act(async () => renderer.unmount());
  return value;
}

function onAndroid(model: string): void {
  jest.replaceProperty(Platform, 'OS', 'android');
  jest.spyOn(Platform, 'constants', 'get').mockReturnValue({ Model: model } as unknown as typeof Platform.constants);
}

describe('the name of the phone, before it pairs', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("is the model's on Android", async () => {
    onAndroid('Pixel 8');
    expect(await proposed()).toBe('Pixel 8');
  });

  it('is “Device” when Android gives no model', async () => {
    onAndroid('');
    expect(await proposed()).toBe('Device');
  });

  it('says on iOS whether it is an iPhone or an iPad', async () => {
    const pad = jest.spyOn(Platform as typeof Platform & { isPad: boolean }, 'isPad', 'get').mockReturnValue(false);
    expect(await proposed()).toBe('iPhone');
    pad.mockReturnValue(true);
    expect(await proposed()).toBe('iPad');
  });
});
