// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Stack, useLocalSearchParams } from 'expo-router';
import { Text, View } from 'react-native';

import { formStyles } from '@/components/form';
import { refFrom } from '@/components/gitlab/parts';
import { GithubIssue } from '@/components/issues/GithubIssue';
import { useCapability } from '@/store/connection';

/** An issue of GitHub on a screen of its own (GithubIssue). */
export default function GithubIssueScreen() {
  const params = useLocalSearchParams<{ number: string; projectId: string; folder: string; remote?: string; title?: string }>();
  const supported = useCapability('get-issue');
  const ref = refFrom(params);
  const number = Number(params.number);
  if (!supported || !ref || !Number.isSafeInteger(number) || number <= 0) {
    return (
      <View style={formStyles.center}>
        <Stack.Screen options={{ title: 'Issue' }} />
        <Text style={formStyles.empty}>This issue needs a newer Axiboard on the computer.</Text>
      </View>
    );
  }
  return <GithubIssue issueRef={ref} number={number} title={params.title} />;
}
