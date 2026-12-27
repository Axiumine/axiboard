// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { StyleSheet, View } from 'react-native';

import { FactoryButton } from '@/components/factory/FactoryButton';
import { ErrorText, Hint } from '@/components/form';
import { modelProblem, type useLocalModels } from '@/settings/local-model';
import { spacing } from '@/theme';

/** Under the model for commands: where one is downloaded, and what is wrong with it on the computer, to look at again once it was put right there. */
export function ModelState({ models }: { models: ReturnType<typeof useLocalModels> }) {
  if (!models.data) return null;
  const problem = modelProblem(models.data);
  return (
    <View style={styles.state}>
      <Hint>A new model is downloaded at the computer, in its Settings › Voice.</Hint>
      <ErrorText>{problem}</ErrorText>
      {problem ? (
        <FactoryButton
          label="Look again"
          onPress={() => {
            void models.refetch();
          }}
          disabled={models.isFetching}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  state: { gap: spacing.sm, alignItems: 'flex-start' },
});
