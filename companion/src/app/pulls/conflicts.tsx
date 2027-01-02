// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Stack, useLocalSearchParams } from 'expo-router';
import { Text, View } from 'react-native';

import { formStyles } from '@/components/form';
import { ConflictsView } from '@/components/pulls/ConflictsView';
import { useCapability } from '@/store/connection';

type Params = { projectId: string; folder: string; forge: string; remote?: string; number: string; base: string; branch: string; hand?: string };

/** The conflicts of a pull request or a merge request on a screen of its own, and their resolution by hand. */
export default function ConflictsScreen() {
  const { projectId, folder, forge, remote, number, base, branch, hand } = useLocalSearchParams<Params>();
  const can = useCapability('get-pull-conflicts');
  const canResolve = useCapability('resolve-pull-conflicts');
  const isKnown = (forge === 'github' || forge === 'gitlab') && !!projectId && !!folder && !!base && Number(number) > 0;
  return (
    <>
      <Stack.Screen options={{ title: 'Conflicts' }} />
      {can && isKnown ? (
        <ConflictsView of={{ projectId, folder, forge, remote: remote || undefined, number: Number(number), base, branch }} isByHand={hand === '1' && canResolve} />
      ) : (
        <View style={formStyles.center}>
          <Text style={formStyles.empty}>{can ? 'This screen was opened without a pull request.' : 'The conflicts need a newer Axiboard on the computer.'}</Text>
        </View>
      )}
    </>
  );
}
