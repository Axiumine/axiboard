// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Stack } from 'expo-router';

import { SessionMapScreen } from '@/components/session-map/SessionMapScreen';

/** The map of the sessions, with a head of its own: the pages it opens beside itself do not rename it. */
export default function SessionMapRoute() {
  return (
    <>
      <Stack.Screen options={{ headerShown: false, title: 'Session map' }} />
      <SessionMapScreen />
    </>
  );
}
