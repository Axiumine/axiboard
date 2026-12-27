// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useLocalSearchParams } from 'expo-router';
import { Text, View } from 'react-native';

import { formStyles } from '@/components/form';
import { ManageList, type ManageSection } from '@/components/gitlab/ManageList';
import { refFrom } from '@/components/gitlab/parts';
import { useCapability } from '@/store/connection';

export default function GitlabManageScreen() {
  const params = useLocalSearchParams<{ projectId: string; folder: string; remote?: string; section?: ManageSection }>();
  const supported = useCapability('get-gitlab-ci-file');
  const ref = refFrom(params);
  if (!supported || !ref) {
    return (
      <View style={formStyles.center}>
        <Text style={formStyles.empty}>This list needs a newer Axiboard on the computer.</Text>
      </View>
    );
  }
  return <ManageList gitlabRef={ref} section={params.section ?? 'runners'} />;
}
