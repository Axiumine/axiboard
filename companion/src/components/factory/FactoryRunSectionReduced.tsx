// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Alert, StyleSheet, Text, View } from 'react-native';

import { LEVEL_LABELS, STOP_ALL, autopilotLine, canStopAll, pauseRequest, stateLine } from '@/factory/model';
import { useFactorySend } from '@/factory/queries';
import type { Project } from '@/projects/model';
import { colors, spacing } from '@/theme';
import type { FactoryStateDto } from '@axiboard/shared/remote/dto-factory';
import { Section } from '../project/Section';
import { FactoryButton } from './FactoryButton';
import { useFactoryAsk } from './FactoryRunAsk';

/**
 * The top of the reduced Factory tab, the one a computer that lacks the full tab gets: how the factory is (off, paused, running),
 * Pause or Resume and Stop all, and Ask the factory with its answer. What it does not offer is done on the computer.
 */
export function FactoryRunSectionReduced({ project, state }: { project: Project; state: FactoryStateDto }) {
  const { busy, send } = useFactorySend(project.id);
  const ask = useFactoryAsk(project.id, send, busy);

  const stopAll = () =>
    Alert.alert('Stop everything?', 'Every job of this project stops, and the factory is paused. A stopped job can be retried.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Stop all',
        style: 'destructive',
        onPress: () => {
          void send(STOP_ALL);
        },
      },
    ]);

  return (
    <>
      <Section title="Factory">
        <Text style={styles.status}>{stateLine(state)}</Text>
        <Text style={styles.meta}>
          {LEVEL_LABELS[state.level]} · {autopilotLine(state.autopilot)}
        </Text>
        {!state.enabled ? <Text style={styles.meta}>Turn the factory on from the Factory tab on the computer: it asks for your consent there.</Text> : null}
        {state.enabled ? (
          <View style={styles.actions}>
            <FactoryButton
              label={state.paused ? 'Resume' : 'Pause'}
              disabled={busy}
              onPress={() => {
                void send(pauseRequest(!state.paused));
              }}
            />
            <FactoryButton label="Stop all" danger disabled={busy || !canStopAll(state.jobs)} onPress={stopAll} />
            {ask.button}
          </View>
        ) : null}
      </Section>
      {ask.answer}
    </>
  );
}

const styles = StyleSheet.create({
  status: { color: colors.text, fontSize: 16, fontWeight: '600' },
  meta: { color: colors.textFaint, fontSize: 12, marginTop: 2 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.sm },
});
