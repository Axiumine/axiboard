// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Stack, useLocalSearchParams } from 'expo-router';
import { Text, View } from 'react-native';

import { formStyles } from '@/components/form';
import { JobDetail } from '@/components/gitlab/JobDetail';
import { refFrom } from '@/components/gitlab/parts';
import { useCapability } from '@/store/connection';

/** Job on a screen of its own (JobDetail). */
export default function GitlabJobDetailScreen() {
  const params = useLocalSearchParams<{ id: string; projectId: string; folder: string; remote?: string; title?: string }>();
  const supported = useCapability('get-gitlab-job');
  const ref = refFrom(params);
  const id = Number(params.id);
  if (!supported || !ref || !Number.isSafeInteger(id) || id <= 0) {
    return (
      <View style={formStyles.center}>
        <Stack.Screen options={{ title: 'Job' }} />
        <Text style={formStyles.empty}>This job needs a newer Axiboard on the computer.</Text>
      </View>
    );
  }
  return <JobDetail gitlabRef={ref} id={id} title={params.title} />;
}
