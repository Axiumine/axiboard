// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Stack, useLocalSearchParams } from 'expo-router';
import { Text, View } from 'react-native';

import { formStyles } from '@/components/form';
import { PipelineDetail } from '@/components/gitlab/PipelineDetail';
import { refFrom } from '@/components/gitlab/parts';
import { useCapability } from '@/store/connection';

/** Pipeline on a screen of its own (PipelineDetail). */
export default function GitlabPipelineDetailScreen() {
  const params = useLocalSearchParams<{ id: string; projectId: string; folder: string; remote?: string; title?: string }>();
  const supported = useCapability('get-gitlab-pipeline');
  const ref = refFrom(params);
  const id = Number(params.id);
  if (!supported || !ref || !Number.isSafeInteger(id) || id <= 0) {
    return (
      <View style={formStyles.center}>
        <Stack.Screen options={{ title: 'Pipeline' }} />
        <Text style={formStyles.empty}>This pipeline needs a newer Axiboard on the computer.</Text>
      </View>
    );
  }
  return <PipelineDetail gitlabRef={ref} id={id} title={params.title} />;
}
