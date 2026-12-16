// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Stack, useLocalSearchParams } from 'expo-router';
import { Text, View } from 'react-native';

import { DeploymentsView } from '@/components/actions/manage';
import { refFrom } from '@/components/actions/parts';
import { formStyles } from '@/components/form';
import { useCapability } from '@/store/connection';
import { DEVICE } from '@/shell/words';

/** Management in the Actions view: Deployments (DeploymentsView). */
export default function ActionsDeploymentsScreen() {
  const params = useLocalSearchParams<{ projectId: string; folder: string; remote?: string }>();
  const supported = useCapability('get-actions-deployments');
  const ref = refFrom(params);
  if (!supported || !ref) {
    return (
      <View style={formStyles.center}>
        <Stack.Screen options={{ title: 'Deployments' }} />
        <Text style={formStyles.empty}>Seeing deployments on this {DEVICE} needs a newer Axiboard on the computer.</Text>
      </View>
    );
  }
  return <DeploymentsView actionsRef={ref} />;
}
