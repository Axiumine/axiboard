// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What Claude may do without asking, which is the permission mode of Settings › CLIs: only Continue saves it, as on the
// computer. A mode is suggested to a new install that has none; any other finds the one it has.
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { ErrorText, Hint } from '@/components/form';
import { useInstallation } from '@/installation/queries';
import { saveGlobalSettings, useGlobalSettings } from '@/settings/queries';
import { colors, spacing } from '@/theme';
import { NO_ASKING_MODE, FIRST_STEPS, SUGGESTED_MODE, choicesWith, noteOn, type Mode, type ModeChoice } from '@axiboard/shared/first-steps';

const WORDS = FIRST_STEPS.permissions;

export interface PermissionsState {
  choices: readonly ModeChoice[];
  /** Undefined when none is selected. */
  picked: Mode | undefined;
  pick: (mode: Mode) => void;
  /** What there is to know of the Claude Code of the computer. */
  note: string;
  problem: string;
  /** Saves what is picked where it is not what there is; whether to go on. */
  save: () => Promise<boolean>;
}

export function usePermissions(isNew: boolean): PermissionsState {
  const { parts } = useInstallation(true, ['claude']);
  const current = (useGlobalSettings().data?.values.permissionMode ?? null) as Mode;
  const [chosen, pick] = useState<Mode>();
  const [problem, setProblem] = useState('');
  const isToChoose = isNew && current === null;
  const note = noteOn(parts?.[0]?.row);
  const atFirst = isToChoose ? (note ? undefined : SUGGESTED_MODE) : current;
  const picked = chosen === undefined ? atFirst : chosen;
  const save = async () => {
    setProblem('');
    if (picked === undefined || picked === current) return true;
    try {
      await saveGlobalSettings({ permissionMode: picked });
      return true;
    } catch (err) {
      setProblem(err instanceof Error ? err.message : String(err));
      return false;
    }
  };
  return { choices: choicesWith(isToChoose ? undefined : current), picked, pick, note, problem, save };
}

function ModeRow({ choice: { value, label, desc }, isPicked, pick }: { choice: ModeChoice; isPicked: boolean; pick: (mode: Mode) => void }) {
  return (
    <Pressable onPress={() => pick(value)} style={[styles.mode, isPicked && styles.picked]} accessibilityRole="radio" accessibilityLabel={label} accessibilityState={{ selected: isPicked }}>
      <Text style={styles.label}>{value === SUGGESTED_MODE ? `${label} (suggested)` : label}</Text>
      {desc ? <Hint>{desc}</Hint> : null}
    </Pressable>
  );
}

export function PermissionsStep({ permissions: { choices, picked, pick, note, problem } }: { permissions: PermissionsState }) {
  return (
    <>
      {note ? <Text style={styles.warning}>{note}</Text> : null}
      <View style={styles.modes} accessibilityRole="radiogroup" accessibilityLabel="Permission mode">
        {choices.map((choice) => (
          <ModeRow key={choice.value} choice={choice} isPicked={choice.value === picked} pick={pick} />
        ))}
      </View>
      {picked === NO_ASKING_MODE ? <Text style={styles.warning} accessibilityLiveRegion="polite">{`${WORDS.bypass} ${WORDS.bypassWhy}`}</Text> : null}
      <Hint>{WORDS.more}</Hint>
      <ErrorText>{problem}</ErrorText>
    </>
  );
}

const styles = StyleSheet.create({
  modes: { gap: spacing.sm },
  mode: { gap: 2, padding: spacing.md, borderRadius: 10, borderWidth: 1, borderColor: colors.border },
  picked: { borderColor: colors.accent, backgroundColor: 'rgba(128,136,255,0.15)' },
  label: { color: colors.text, fontSize: 15 },
  warning: { color: colors.attention, fontSize: 13, lineHeight: 18 },
});
