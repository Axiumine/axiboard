// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where Set up Axiboard is opened from: a notice over the projects while a new install has not been set up, and a row of the
// settings at any time.
import { router, type Href } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { FactoryButton } from '@/components/factory/FactoryButton';
import { Hint } from '@/components/form';
import { Section } from '@/components/project/Section';
import { endFirstSteps, useFirstStepsOffered, useIsNewInstall } from '@/first-steps/queries';
import { useConnection } from '@/store/connection';
import { colors, spacing } from '@/theme';
import { FIRST_STEPS } from '@axiboard/shared/first-steps';

const ABOUT = 'Agents, permissions, voice, notifications and a first project, one step at a time.';
const open = () => router.push('/first-steps' as Href);

export function FirstStepsNotice() {
  const isNew = useIsNewInstall();
  const name = useConnection((s) => s.desktop?.name ?? 'the computer');
  if (!isNew) return null;
  return (
    <View style={styles.notice} accessibilityRole="summary">
      <Text style={styles.title}>{`${FIRST_STEPS.title} on ${name}`}</Text>
      <Text style={styles.text}>{ABOUT}</Text>
      <View style={styles.buttons}>
        <FactoryButton label="Open" accessibilityLabel={FIRST_STEPS.title} onPress={open} />
        <Pressable onPress={() => void endFirstSteps()} style={styles.later} accessibilityRole="button">
          <Text style={styles.quiet}>Not now</Text>
        </Pressable>
      </View>
    </View>
  );
}

export function FirstStepsRow() {
  const isOffered = useFirstStepsOffered();
  if (!isOffered) return null;
  return (
    <Section title={FIRST_STEPS.title} action="Open" onAction={open}>
      <Hint>{ABOUT}</Hint>
    </Section>
  );
}

const styles = StyleSheet.create({
  notice: { gap: spacing.xs, margin: spacing.sm, padding: spacing.md, borderRadius: 10, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, backgroundColor: colors.surface },
  title: { color: colors.text, fontSize: 15, fontWeight: '600' },
  text: { color: colors.textDim, fontSize: 13 },
  buttons: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  later: { minHeight: 44, justifyContent: 'center' },
  quiet: { color: colors.textDim, fontSize: 15 },
});
