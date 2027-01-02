// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { StyleSheet, View } from 'react-native';

import { modelProblem } from '@axiboard/shared/voice-setting-words';
import { FactoryButton } from '@/components/factory/FactoryButton';
import { ErrorText, Hint } from '@/components/form';
import { LocalModels } from '@/components/settings/LocalModels';
import type { useLocalModels } from '@/settings/local-model';
import { spacing } from '@/theme';

/** Under the model for commands: what there is to download and to try, and what is wrong on the computer, to look at again once it was put right there. */
export function ModelState({ models, chosen }: { models: ReturnType<typeof useLocalModels>; chosen: string }) {
  if (!models.data) return null;
  const problem = modelProblem(models.data);
  return (
    <View style={styles.state}>
      {models.data.all ? <LocalModels state={models.data} chosen={chosen} /> : <Hint>A new model is downloaded at the computer, in its Settings › Voice.</Hint>}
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
