// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Stack, useLocalSearchParams } from 'expo-router';
import { Text, View } from 'react-native';

import { formStyles } from '@/components/form';
import { IssueDetail } from '@/components/gitlab/IssueDetail';
import { refFrom } from '@/components/gitlab/parts';
import { useCapability } from '@/store/connection';

/** Issue on a screen of its own (IssueDetail). */
export default function GitlabIssueDetailScreen() {
  const params = useLocalSearchParams<{ number: string; projectId: string; folder: string; remote?: string; title?: string }>();
  const supported = useCapability('get-gitlab-issue');
  const ref = refFrom(params);
  const id = Number(params.number);
  if (!supported || !ref || !Number.isSafeInteger(id) || id <= 0) {
    return (
      <View style={formStyles.center}>
        <Stack.Screen options={{ title: 'Issue' }} />
        <Text style={formStyles.empty}>This issue needs a newer Axiboard on the computer.</Text>
      </View>
    );
  }
  return <IssueDetail gitlabRef={ref} number={id} title={params.title} />;
}
