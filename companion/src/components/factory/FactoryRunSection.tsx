// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Alert, StyleSheet, Text, View } from 'react-native';

import { STOP_ALL, pauseRequest } from '@/factory/model';
import { useFactorySend } from '@/factory/queries';
import { openAppNote, pauseLine, runView, type FullState } from '@/factory/run-model';
import type { Project } from '@/projects/model';
import { colors, spacing } from '@/theme';
import { RUN_TEXT } from '@axiboard/shared/factory-run-text';
import { Section } from '../project/Section';
import { FactoryAutonomy } from './FactoryAutonomy';
import { FactoryButton } from './FactoryButton';
import { useFactoryAsk } from './FactoryRunAsk';

/** Which items the queue sheet starts from: every one that can run (`queue`), or the one the user picks (`one`). */
export type PickMode = 'queue' | 'one';

/**
 * The top of the Factory tab, the run bar of the desktop: how the factory is (running, paused and why, waiting for the quota or the
 * machine, a provider that takes no new stage), its slots, quota and jobs of the day, the buttons that start, pause and stop it,
 * the level of autonomy, and Ask the factory. Run the queue and Run one item open the queue sheet through `onPick`.
 */
export function FactoryRunSection({ project, state, onPick }: { project: Project; state: FullState; onPick?: (mode: PickMode) => void }) {
  const view = runView(state);
  const { busy, send } = useFactorySend(project.id);
  const ask = useFactoryAsk(project.id, send, busy);
  const openNote = openAppNote(view.autonomy, state.platform);

  const stopAll = () =>
    Alert.alert(RUN_TEXT.stopQuestion, undefined, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: RUN_TEXT.stopAll,
        style: 'destructive',
        onPress: () => {
          void send(STOP_ALL);
        },
      },
    ]);

  return (
    <>
      <Section title="Factory">
        <Text style={styles.status}>{view.headline}</Text>
        {view.notes.map((note) => (
          <Text key={note} style={styles.why}>
            {note}
          </Text>
        ))}
        {view.providerPauses.map((pause) => (
          <Text key={pause.key} style={styles.why}>
            {pauseLine(pause)}
          </Text>
        ))}
        <Text style={styles.meta}>
          {view.slots} · {view.quota} · {view.today}
        </Text>
        <View style={styles.actions}>
          {onPick ? <FactoryButton label={RUN_TEXT.queue} disabled={busy} onPress={() => onPick('queue')} /> : null}
          {onPick ? <FactoryButton label={RUN_TEXT.one} disabled={busy} onPress={() => onPick('one')} /> : null}
          <FactoryButton
            label={view.pauseLabel}
            disabled={busy}
            onPress={() => {
              void send(pauseRequest(!state.paused));
            }}
          />
          {view.canStop ? <FactoryButton label={RUN_TEXT.stopAll} danger disabled={busy} onPress={stopAll} /> : null}
          {ask.button}
        </View>
        <FactoryAutonomy project={project} view={view} marked={(state.marks ?? []).length} />
        {openNote ? <Text style={styles.meta}>{openNote}</Text> : null}
      </Section>
      {ask.answer}
    </>
  );
}

const styles = StyleSheet.create({
  status: { color: colors.text, fontSize: 16, fontWeight: '600' },
  why: { color: colors.attention, fontSize: 12, marginTop: 2 },
  meta: { color: colors.textFaint, fontSize: 12, marginTop: 2 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginVertical: spacing.sm },
});
