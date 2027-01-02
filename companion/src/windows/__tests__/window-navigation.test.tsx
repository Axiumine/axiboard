// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act, useCallback } from 'react';
import { describe, expect, it, jest } from '@jest/globals';
import { useFocusEffect } from 'expo-router/build/useFocusEffect';
import { usePreventRemove } from 'expo-router/build/react-navigation/core/usePreventRemove';
import { createRoot } from 'test-renderer';

import { WindowNavigation } from '../WindowNavigation';

// A page in a window of its own reads again through useFocusEffect, which is the real one here.

jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));

const ran: string[] = [];

function Page({ folder }: { folder: string }) {
  // A file with text that is not saved holds its screen: in a window there is none to hold.
  usePreventRemove(true, () => {});
  useFocusEffect(
    useCallback(() => {
      ran.push(`read ${folder}`);
      return () => {
        ran.push(`left ${folder}`);
      };
    }, [folder]),
  );
  return null;
}

describe('the focus effects of a page in a window of its own', () => {
  it('run as it is shown and when what they read changes, and are cleaned up', async () => {
    const root = createRoot();
    const draw = (folder: string) =>
      act(async () => {
        root.render(
          <WindowNavigation title="Changes">
            <Page folder={folder} />
          </WindowNavigation>,
        );
      });
    await draw('shop');
    expect(ran).toEqual(['read shop']);
    await draw('site');
    expect(ran).toEqual(['read shop', 'left shop', 'read site']);
    await act(async () => {
      root.unmount();
    });
    expect(ran).toEqual(['read shop', 'left shop', 'read site', 'left site']);
  });
});
