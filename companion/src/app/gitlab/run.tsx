// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useLocalSearchParams } from 'expo-router';
import { Text, View } from 'react-native';

import { formStyles } from '@/components/form';
import { refFrom } from '@/components/gitlab/parts';
import { RunPipelineForm } from '@/components/gitlab/RunPipelineForm';
import { useCapability } from '@/store/connection';

export default function GitlabRunScreen() {
  const params = useLocalSearchParams<{ projectId: string; folder: string; remote?: string }>();
  const supported = useCapability('get-gitlab-run-form');
  const ref = refFrom(params);
  if (!supported || !ref) {
    return (
      <View style={formStyles.center}>
        <Text style={formStyles.empty}>Running a pipeline needs a newer Axiboard on the computer.</Text>
      </View>
    );
  }
  return <RunPipelineForm gitlabRef={ref} />;
}
