// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Redirect } from 'expo-router';

import { ComputersLoading } from '@/components/ComputersLoading';
import { NeedsPage } from '@/components/needs/NeedsPage';
import { useConnection } from '@/store/connection';

export default function NeedsScreen() {
  const loaded = useConnection((s) => s.loaded);
  const desktop = useConnection((s) => s.desktop);
  if (!loaded) return <ComputersLoading />;
  if (!desktop) return <Redirect href="/pair" />;
  return <NeedsPage />;
}
