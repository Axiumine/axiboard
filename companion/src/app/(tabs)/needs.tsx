// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Redirect } from 'expo-router';

import { NeedsPage } from '@/components/needs/NeedsPage';
import { ON_COMPUTER } from '@/shell/words';
import { useBesideSidebar } from '@/windows/open';

/** A page of the phone's bar. Beside a sidebar what waits is on top of Projects. */
export default function NeedsScreen() {
  const sidebar = useBesideSidebar() || ON_COMPUTER;
  return sidebar ? <Redirect href="/projects" /> : <NeedsPage />;
}
