// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { Sheet } from '@/components/Sheet';
import { applyState, autonomyAction, confirmationOf, levelRowLabel, levelRows, pickOutcome, runChoice, type LevelRow } from '@/factory/autonomy-model';
import { useFactoryRequest } from '@/factory/queries';
import type { RunView } from '@/factory/run-model';
import type { Project } from '@/projects/model';
import { colors, spacing } from '@/theme';
import { RUN_TEXT } from '@axiboard/shared/factory-run-text';
import type { FactoryAutonomy as Autonomy } from '@axiboard/shared/factory-types';
import { FactoryEnableSheet } from './FactoryEnableSheet';

/** The four levels of autonomy, each with what it does; L3 is closed, with the reason, until ten jobs were merged. */
function Levels({ rows, onPick }: { rows: readonly LevelRow[]; onPick: (row: LevelRow) => void }) {
  return (
    <>
      {rows.map((row) => (
        <Pressable
          key={row.value} onPress={() => onPick(row)} style={({ pressed }) => [styles.level, pressed && styles.pressed]}
          accessibilityRole="button" accessibilityState={{ selected: row.current, disabled: row.lock !== null }}
        >
          <Text style={[styles.name, row.lock !== null && styles.locked]}>{row.label}{row.current ? '  ✓' : ''}</Text>
          <Text style={styles.description}>{row.description}</Text>
          {row.lock ? <Text style={styles.lock}>{row.lock}</Text> : null}
        </Pressable>
      ))}
    </>
  );
}

/**
 * What changing the level does, before it is saved: going up, what will run without the user (for L3 the project's name is typed);
 * going down, what stops. Apply saves it, and Apply and run queues the marked work too. The engine checks it all again, and its
 * words stay under the text; when it says the level changed meanwhile only Close is left.
 */
function Confirmation({ project, from, to, mergedCount, marked, onClose }: { project: Project; from: Autonomy; to: Autonomy; mergedCount: number; marked: number; onClose: () => void }) {
  const change = confirmationOf(from, to, mergedCount, project.name);
  const [typed, setTyped] = useState('');
  const { busy, error, run } = useFactoryRequest(project.id);
  const { ready, changed } = applyState({ typed: change.typed, text: typed, projectName: project.name, busy, error });
  const choice = runChoice(marked);
  const apply = async (runNow: boolean) => {
    if (ready && (await run(autonomyAction({ from, to }, change.typed ? typed : undefined, runNow)))) onClose();
  };
  return (
    <FactoryEnableSheet
      title={change.title} intro={change.intro} points={change.points} extras={change.extras} error={error} closeLabel={changed ? 'Close' : 'Cancel'}
      typed={change.typed ? { name: project.name, value: typed, onChange: setTyped } : undefined} onClose={onClose}
      actions={changed ? [] : [
        { label: 'Apply', disabled: !ready, onPress: () => { void apply(false); } },
        { label: choice.label, disabled: !ready || choice.disabled, hint: choice.hint, onPress: () => { void apply(true); } },
      ]}
    />
  );
}

/** The row of the level of autonomy: tapping opens the four levels, and choosing another opens what it changes. */
export function FactoryAutonomy({ project, view, mergedCount, marked }: { project: Project; view: Pick<RunView, 'autonomy' | 'autonomyLabel' | 'autonomyNote'>; mergedCount: number; marked: number }) {
  const [choosing, setChoosing] = useState(false);
  // The level the user saw when they chose, kept: the state moves on as soon as the computer took the change.
  const [target, setTarget] = useState<{ from: Autonomy; to: Autonomy } | null>(null);
  const rows = levelRows(view.autonomy, mergedCount);
  const pick = (row: LevelRow) => {
    const outcome = pickOutcome(row);
    // A level that is closed says why and leaves the list open, as the desktop's list does.
    if (outcome === 'closed') {
      Alert.alert(row.label, row.lock ?? undefined);
      return;
    }
    setChoosing(false);
    if (outcome === 'confirm') setTarget({ from: view.autonomy, to: row.value });
  };
  return (
    <>
      <Pressable onPress={() => setChoosing(true)} style={({ pressed }) => [styles.row, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={levelRowLabel(RUN_TEXT.autonomy, view)}>
        <View style={styles.flex}>
          <Text style={styles.caption}>{RUN_TEXT.autonomy}</Text>
          <Text style={styles.value}>{view.autonomyLabel}</Text>
          <Text style={styles.description}>{view.autonomyNote}</Text>
        </View>
        <Text style={styles.chevron}>›</Text>
      </Pressable>
      <Sheet visible={choosing} title={RUN_TEXT.autonomy} onClose={() => setChoosing(false)}><Levels rows={rows} onPick={pick} /></Sheet>
      {target ? <Confirmation project={project} from={target.from} to={target.to} mergedCount={mergedCount} marked={marked} onClose={() => setTarget(null)} /> : null}
    </>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.sm },
  flex: { flex: 1 },
  caption: { color: colors.textFaint, fontSize: 12 },
  value: { color: colors.text, fontSize: 15, fontWeight: '600', marginTop: 2 },
  description: { color: colors.textFaint, fontSize: 12, lineHeight: 17, marginTop: 2 },
  chevron: { color: colors.textFaint, fontSize: 22 },
  level: { paddingHorizontal: spacing.xl, paddingVertical: spacing.md, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  name: { color: colors.text, fontSize: 15, fontWeight: '600' },
  locked: { color: colors.textDim },
  lock: { color: colors.attention, fontSize: 12, marginTop: spacing.xs },
  pressed: { opacity: 0.6 },
});
