// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { Dimensions, Platform } from 'react-native';

import { hook, unmountAll } from '@/agents/testing/desktop';
import { useDisplaySize } from '../size';

const system = Platform.OS;
const on = (os: typeof Platform.OS) => Object.defineProperty(Platform, 'OS', { configurable: true, value: os });

describe('what Android’s display size setting changes', () => {
  afterEach(async () => {
    on(system);
    jest.restoreAllMocks();
    await unmountAll();
  });

  it('is the pixels per dp on Android, so that the screens are drawn anew with it', async () => {
    on('android');
    jest.spyOn(Dimensions, 'get').mockReturnValue({ width: 411, height: 914, scale: 3.25, fontScale: 1 });
    expect((await hook(useDisplaySize)).current).toBe(3.25);
  });

  it('is not followed elsewhere: a computer’s changes with its zoom', async () => {
    on('web');
    expect((await hook(useDisplaySize)).current).toBe(0);
  });
});
