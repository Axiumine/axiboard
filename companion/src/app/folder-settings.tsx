// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useLocalSearchParams } from 'expo-router';

import { FolderSettings } from '@/components/settings/FolderSettings';

export default function FolderSettingsScreen() {
  const { path } = useLocalSearchParams<{ path: string }>();
  return <FolderSettings path={path || ''} />;
}
