// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { StyleSheet, View } from 'react-native';

import { FactoryButton } from '@/components/factory/FactoryButton';
import { ErrorText } from '@/components/form';
import { modelProblem, type useLocalModels } from '@/settings/local-model';
import { spacing } from '@/theme';

/** Under the model for commands: what is wrong with it on the computer, to look at again once it was put right there. */
export function ModelState({ models }: { models: ReturnType<typeof useLocalModels> }) {
  const problem = modelProblem(models.data);
  if (!problem) return null;
  return (
    <View style={styles.state}>
      <ErrorText>{problem}</ErrorText>
      <FactoryButton label="Look again" onPress={() => { void models.refetch(); }} disabled={models.isFetching} />
    </View>
  );
}

const styles = StyleSheet.create({
  state: { gap: spacing.sm, alignItems: 'flex-start' },
});
