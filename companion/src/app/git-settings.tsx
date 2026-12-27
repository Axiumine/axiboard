// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ScrollView } from 'react-native';

import { Chips, formStyles } from '@/components/form';
import { GlobalSettings } from '@/components/git-settings/GlobalSettings';
import { RepositorySettings } from '@/components/git-settings/RepositorySettings';

/** The Git Graph's settings: this repository's, and the preferences for all of them. */
export default function GitSettingsScreen() {
  const { projectId, folder } = useLocalSearchParams<{ projectId: string; folder: string }>();
  const [tab, setTab] = useState<'repository' | 'global'>('repository');
  if (!projectId || !folder) return null;
  return (
    <ScrollView style={formStyles.screen} contentContainerStyle={formStyles.content} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: 'Git Graph settings' }} />
      <Chips
        items={[
          { key: 'repository', label: 'This Repository' },
          { key: 'global', label: 'Global Preferences' },
        ]}
        selected={tab}
        onSelect={setTab}
      />
      {tab === 'repository' ? <RepositorySettings projectId={projectId} folder={folder} /> : <GlobalSettings />}
    </ScrollView>
  );
}
