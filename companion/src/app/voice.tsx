// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Stack } from 'expo-router';

import { VoiceScreen } from '@/components/voice/VoiceScreen';
import { PopOutSpec } from '@/windows/PopOut';

/** What the voice of the computer is at, and the plan of its board. */
export default function VoiceRoute() {
  return (
    <>
      <Stack.Screen options={{ headerRight: () => <PopOutSpec spec={{ kind: 'voice' }} /> }} />
      <VoiceScreen />
    </>
  );
}
