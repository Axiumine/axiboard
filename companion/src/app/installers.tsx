// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Stack } from 'expo-router';

import { InstallersPage } from '@/components/installers/InstallersPage';

export default function InstallersScreen() {
  return (
    <>
      <Stack.Screen options={{ title: 'Installers' }} />
      <InstallersPage />
    </>
  );
}
