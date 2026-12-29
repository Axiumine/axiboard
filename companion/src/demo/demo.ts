// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { SavedDesktop } from '@/store/desktops';

// The demo: the app on made-up sample data, with no computer and no network, for those who have none
// (a store's reviewer). It stands in for a paired computer, and is never saved as one.

export const DEMO_ID = 'demo';

export const DEMO_DESKTOP: SavedDesktop = {
  deviceId: DEMO_ID,
  name: 'Demo computer',
  addresses: [],
  port: 0,
  desktopKey: '',
  devicePublicKey: '',
  deviceSecretKey: '',
  pairedAt: 0,
};

export const isDemo = (desktop: Pick<SavedDesktop, 'deviceId'> | null | undefined): boolean => desktop?.deviceId === DEMO_ID;
