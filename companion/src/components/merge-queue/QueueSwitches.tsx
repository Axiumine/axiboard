// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Alert, StyleSheet, Text, View } from 'react-native';

import { FactoryButton } from '@/components/factory/FactoryButton';
import { SwitchRow } from '@/components/form';
import { useQueueSwitchSupported } from '@/merge-queue/setup';
import { colors, spacing } from '@/theme';
import { AUTO_FIXER, turnOffQuestion } from '@axiboard/shared/merge-queue-text';
import type { MergeQueueStateDto } from '@axiboard/shared/remote/dto-merge-queue';

const OLD_COMPUTER = 'To turn the queue off or change its automatic fixer from here, update Axiboard on the computer.';

/** The automatic fixer of a queue that is on, and turning the queue off once the user confirms. */
export function QueueSwitches({ state, busy, onAutoFixer, onTurnOff }: { state: MergeQueueStateDto; busy: boolean; onAutoFixer: (on: boolean) => void; onTurnOff: () => void }) {
  const canSwitch = useQueueSwitchSupported();
  if (!canSwitch) return <Text style={styles.note}>{OLD_COMPUTER}</Text>;
  const ask = () =>
    Alert.alert('Turn off', turnOffQuestion(state), [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Turn off', style: 'destructive', onPress: onTurnOff },
    ]);
  return (
    <>
      <SwitchRow label={AUTO_FIXER} value={state.autoFixer} onChange={onAutoFixer} disabled={busy} />
      <View style={styles.actions}>
        <FactoryButton label="Turn off" danger disabled={busy} onPress={ask} />
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  note: { color: colors.textDim, fontSize: 13, lineHeight: 19, paddingTop: spacing.sm },
  actions: { flexDirection: 'row', paddingTop: spacing.md },
});
