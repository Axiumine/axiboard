// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { Platform } from 'react-native';

import { hook, unmountAll } from '@/agents/testing/desktop';
import { useSideRoom } from '../sideRoom';

jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 24, bottom: 0, left: 48, right: 12 }) }));

const system = Platform.OS;
const on = (os: typeof Platform.OS) => Object.defineProperty(Platform, 'OS', { configurable: true, value: os });

describe('the room at the sides of a phone on its side', () => {
  afterEach(async () => {
    on(system);
    await unmountAll();
  });

  it('keeps the screens out of a camera cut-out on Android', async () => {
    on('android');
    expect((await hook(useSideRoom)).current).toEqual({ paddingLeft: 48, paddingRight: 12 });
  });

  it('is none where the app keeps clear by itself', async () => {
    on('ios');
    expect((await hook(useSideRoom)).current).toBeUndefined();
  });
});
