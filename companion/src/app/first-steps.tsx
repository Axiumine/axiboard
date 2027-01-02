// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { PermissionsStep, usePermissions } from '@/components/first-steps/PermissionsStep';
import { ErrorText, Hint } from '@/components/form';
import { PartRow } from '@/components/installation/InstallationSection';
import { SettingFields } from '@/components/settings/CatalogTab';
import { endFirstSteps, useIsNewInstall } from '@/first-steps/queries';
import { checkAgain, useInstallation } from '@/installation/queries';
import { useGlobalSettings } from '@/settings/queries';
import { useCapability } from '@/store/connection';
import { colors, spacing } from '@/theme';
import { FIRST_AGENTS, FIRST_STEPS } from '@axiboard/shared/first-steps';
import { ALERT_FIELDS } from '@axiboard/shared/settings-choices';

const ALERTS = ALERT_FIELDS.map(({ key }) => key);
const DICTATION_BUTTON = 'voiceDictationButton';
const VOICE = { title: 'Dictate in any text field', text: 'On the computer, press the microphone on a field and speak: the words are written there. The engine is the computer’s, and writes what you dictate here too.' };

function AgentsStep() {
  const { parts, problem } = useInstallation(true, FIRST_AGENTS);
  return (
    <>
      {parts?.map((one) => (
        <PartRow key={one.part.id} {...one} />
      ))}
      {!parts && !problem ? <ActivityIndicator color={colors.accent} /> : null}
      <ErrorText>{problem}</ErrorText>
      <Action label="Check again" onPress={checkAgain} />
    </>
  );
}

function Action({ label, isMain = false, isBusy = false, onPress }: { label: string; isMain?: boolean; isBusy?: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} disabled={isBusy} style={[styles.action, isBusy && styles.off]} accessibilityRole="button" accessibilityState={{ disabled: isBusy }}>
      <Text style={isMain ? styles.main : styles.quiet}>{label}</Text>
    </Pressable>
  );
}

interface Step {
  title: string;
  text: string;
  body: ReactNode;
  /** Before the next step; false stays on this one. */
  onContinue?: () => Promise<boolean>;
}

/** The steps this computer has: one without a microphone for Axiboard, as a server, has no dictation to set. */
function useSteps(): Step[] {
  const permissions = usePermissions(useIsNewInstall());
  const values = useGlobalSettings().data?.values ?? {};
  const hasSpeech = useCapability('get-speech');
  const hasVoice = hasSpeech && DICTATION_BUTTON in values;
  return [
    { ...FIRST_STEPS.agents, body: <AgentsStep /> },
    { title: FIRST_STEPS.permissions.title, text: FIRST_STEPS.permissions.text, body: <PermissionsStep permissions={permissions} />, onContinue: permissions.save },
    ...(hasVoice ? [{ ...VOICE, body: <SettingFields keys={['voiceEngine', DICTATION_BUTTON]} /> }] : []),
    { ...FIRST_STEPS.notifications, body: <SettingFields keys={ALERTS} /> },
    { ...FIRST_STEPS.project, body: <Hint>Its name, its folders and how to work in a repository are on the next page.</Hint> },
  ];
}

const close = (next: () => void) => {
  void endFirstSteps();
  next();
};

/**
 * Set up Axiboard, as at the first start of the computer, one step at a time: each can be left out, and nothing starts or is
 * downloaded without a tap. Pairing a phone is not here: it is done at the computer.
 */
export default function FirstStepsScreen() {
  const steps = useSteps();
  const [at, setAt] = useState(0);
  const [isBusy, setBusy] = useState(false);
  const step = steps[Math.min(at, steps.length - 1)]!;
  const isLast = at >= steps.length - 1;
  const goOn = async () => {
    setBusy(true);
    const isDone = (await step.onContinue?.()) ?? true;
    setBusy(false);
    if (isDone) setAt(at + 1);
  };
  return (
    <View style={styles.screen}>
      <ScrollView key={step.title} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Hint>{`Step ${at + 1} of ${steps.length}`}</Hint>
        <Text style={styles.title} accessibilityRole="header">
          {step.title}
        </Text>
        <Text style={styles.text}>{step.text}</Text>
        {step.body}
      </ScrollView>
      <View style={styles.foot}>
        {isLast ? null : <Action label="Close setup" onPress={() => close(() => router.back())} />}
        <View style={styles.gap} />
        {at > 0 ? <Action label="Back" onPress={() => setAt(at - 1)} /> : null}
        {isLast ? <Action label="Finish without a project" onPress={() => close(() => router.back())} /> : null}
        {isLast ? <Action label="New project…" isMain onPress={() => close(() => router.replace('/new-project'))} /> : <Action label="Continue" isMain isBusy={isBusy} onPress={() => void goOn()} />}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { gap: spacing.md, padding: spacing.lg, paddingBottom: 48 },
  title: { color: colors.text, fontSize: 20, fontWeight: '700' },
  text: { color: colors.textDim, fontSize: 15, lineHeight: 21 },
  foot: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, backgroundColor: colors.surface },
  gap: { flex: 1 },
  action: { minHeight: 44, justifyContent: 'center' },
  main: { color: colors.accent, fontSize: 15, fontWeight: '600' },
  quiet: { color: colors.textDim, fontSize: 15 },
  off: { opacity: 0.5 },
});
