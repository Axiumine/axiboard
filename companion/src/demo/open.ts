// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { homeHref } from '@/needs/home';
import { router } from 'expo-router';

import { useConnection } from '@/store/connection';
import { leaveScreens } from '@/store/switch-computer';

/** Into the demo, on its first screen. */
export function openDemo() {
  useConnection.getState().startDemo();
  leaveScreens();
  router.replace(homeHref);
}

/** Out of the demo, back to the pairing screen. */
export function closeDemo() {
  useConnection.getState().leaveDemo();
  leaveScreens();
  router.replace('/pair');
}
