// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The phone's bar under a project's page, as under the home pages, lit on Projects.
import { router, type Href } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppTabBar } from '@/components/AppTabBar';

export function ProjectBar() {
  const { bottom } = useSafeAreaInsets();
  // Back to the tabs under this page, on the one pressed.
  return <AppTabBar selected={['projects']} onTab={(name) => router.dismissTo((name === 'index' ? '/' : `/${name}`) as Href)} bottomInset={bottom} />;
}
