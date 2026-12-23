// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Stack, useLocalSearchParams } from 'expo-router';
import { Text, View } from 'react-native';

import { PendingView } from '@/components/actions/pending';
import { refFrom } from '@/components/actions/parts';
import { formStyles } from '@/components/form';
import { useCapability } from '@/store/connection';
import { DEVICE } from '@/shell/words';

/** Management in the Actions view: Pending jobs (PendingView). */
export default function ActionsPendingScreen() {
  const params = useLocalSearchParams<{ projectId: string; folder: string; remote?: string }>();
  const supported = useCapability('get-actions-pending');
  const ref = refFrom(params);
  if (!supported || !ref) {
    return (
      <View style={formStyles.center}>
        <Stack.Screen options={{ title: 'Pending jobs' }} />
        <Text style={formStyles.empty}>Seeing the pending jobs on this {DEVICE} needs a newer Axiboard on the computer.</Text>
      </View>
    );
  }
  return <PendingView actionsRef={ref} />;
}
