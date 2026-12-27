// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useLocalSearchParams } from 'expo-router';
import { Text, View } from 'react-native';

import { formStyles } from '@/components/form';
import { refFrom } from '@/components/gitlab/parts';
import { ScheduleForm } from '@/components/gitlab/ScheduleForm';
import { useCapability } from '@/store/connection';

export default function GitlabScheduleScreen() {
  const params = useLocalSearchParams<{ projectId: string; folder: string; remote?: string; id?: string }>();
  const supported = useCapability('get-gitlab-pipelines-manage');
  const ref = refFrom(params);
  if (!supported || !ref) {
    return (
      <View style={formStyles.center}>
        <Text style={formStyles.empty}>Pipeline schedules needs a newer Axiboard on the computer.</Text>
      </View>
    );
  }
  return <ScheduleForm gitlabRef={ref} id={Number(params.id) || null} />;
}
