// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Stack, useLocalSearchParams } from 'expo-router';
import { Text, View } from 'react-native';

import { formStyles } from '@/components/form';
import { MergeRequestDetail } from '@/components/gitlab/MergeRequestDetail';
import { refFrom } from '@/components/gitlab/parts';
import { useCapability } from '@/store/connection';

/** Merge request on a screen of its own (MergeRequestDetail). */
export default function GitlabMergeRequestDetailScreen() {
  const params = useLocalSearchParams<{ iid: string; projectId: string; folder: string; remote?: string; title?: string }>();
  const supported = useCapability('get-gitlab-merge-request');
  const ref = refFrom(params);
  const id = Number(params.iid);
  if (!supported || !ref || !Number.isSafeInteger(id) || id <= 0) {
    return (
      <View style={formStyles.center}>
        <Stack.Screen options={{ title: 'Merge request' }} />
        <Text style={formStyles.empty}>This merge request needs a newer Axiboard on the computer.</Text>
      </View>
    );
  }
  return <MergeRequestDetail gitlabRef={ref} iid={id} title={params.title} />;
}
