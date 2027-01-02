// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The board of the voice, and what this device says to it. An older computer
// gives it to look at alone: the goal, how far each step is, who thought of it
// and how much left the computer, with Pause and Stop.
import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { VoiceBoardDto, VoicePlanDto, VoiceStepDto } from '@axiboard/shared/remote/dto-voice';
import { FactoryButton } from '@/components/factory/FactoryButton';
import { ErrorText, Hint } from '@/components/form';
import { PlanBoard } from '@/components/voice/PlanBoard';
import { VoiceSaid } from '@/components/voice/VoiceSaid';
import { colors, spacing } from '@/theme';
import { endOrPause, useHasVoice, useVoice } from '@/voice/queries';
import { useHasPlan, useWholeBoard } from '@/voice/plan';
import { useMaySay } from '@/voice/said';
import { PLAN_TEXT, sentText, stepState, stepText, thinkingText, voiceText, whoWrote } from '@/voice/words';

const STATE_COLOR: Partial<Record<VoiceStepDto['state'], string>> = { running: colors.accent, done: colors.running, failed: colors.danger };

function Step({ step, place }: { step: VoiceStepDto; place: number }) {
  const state = stepState(step);
  const color = step.isYours ? colors.attention : (STATE_COLOR[step.state] ?? colors.textDim);
  return (
    <View style={styles.step} accessible accessibilityLabel={[`Step ${place}`, stepText(step), state].filter(Boolean).join('. ')}>
      <Text style={styles.place}>{place}</Text>
      <View style={styles.what}>
        <Text style={styles.text}>{stepText(step)}</Text>
        {state ? <Text style={[styles.state, { color }]}>{state}</Text> : null}
      </View>
    </View>
  );
}

function Actions({ plan: { id, state } }: { plan: VoicePlanDto }) {
  const [refused, setRefused] = useState<string | null>(null);
  const ask = (method: Parameters<typeof endOrPause>[0]) => {
    setRefused(null);
    void endOrPause(method, id).then(setRefused);
  };
  const isAtWork = state === 'approved';
  return (
    <>
      {isAtWork || state === 'paused' ? (
        <View style={styles.actions}>
          {isAtWork ? <FactoryButton label="Pause" accessibilityLabel="Pause the plan" onPress={() => ask('pause-voice-plan')} /> : null}
          <FactoryButton danger label="Stop" accessibilityLabel="Stop the plan" onPress={() => ask('stop-voice-plan')} />
        </View>
      ) : null}
      <ErrorText>{refused}</ErrorText>
    </>
  );
}

function Plan({ plan }: { plan: VoicePlanDto }) {
  return (
    <>
      <Text style={styles.goal} accessibilityRole="header">
        {plan.goal}
      </Text>
      <Hint>{PLAN_TEXT[plan.state]}</Hint>
      <Actions key={plan.id} plan={plan} />
      <View style={styles.steps}>
        {plan.steps.map((step, index) => (
          <Step key={index} step={step} place={index + 1} />
        ))}
      </View>
    </>
  );
}

function Board({ board: { thinking, by, sent, hasProblem, plan } }: { board: VoiceBoardDto }) {
  return (
    <>
      {thinking ? (
        <Text style={styles.text} accessibilityLiveRegion="polite">
          {thinkingText(thinking)}
        </Text>
      ) : null}
      <ErrorText>{hasProblem ? 'Something did not go well: see what at the computer.' : null}</ErrorText>
      {plan ? <Plan plan={plan} /> : null}
      {plan ? <Hint>{whoWrote(by)}</Hint> : null}
      {thinking?.asks ? null : <Hint>{sentText(sent)}</Hint>}
    </>
  );
}

export function VoiceScreen() {
  const insets = useSafeAreaInsets();
  const isOffered = useHasVoice();
  const voice = useVoice();
  const maySay = useMaySay();
  const hasPlan = useHasPlan();
  const whole = useWholeBoard();
  const none = isOffered ? `No plan now. Ask the voice${maySay ? '' : ', at the computer,'} to think a task through.` : 'This computer has no voice to look at, or it is not connected.';
  return (
    <ScrollView style={styles.screen} contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + spacing.lg }]} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
      {voice ? (
        <Text style={styles.now} accessibilityLabel={`The voice: ${voiceText(voice)}`} accessibilityLiveRegion="polite">
          {voiceText(voice)}
        </Text>
      ) : null}
      {whole ? <PlanBoard board={whole} /> : voice?.board && !hasPlan ? <Board board={voice.board} /> : <Hint>{none}</Hint>}
      <VoiceSaid />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg, gap: spacing.md },
  now: { color: colors.accent, fontSize: 15, fontWeight: '600' },
  goal: { color: colors.text, fontSize: 17, fontWeight: '600' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  steps: { gap: spacing.sm },
  step: { flexDirection: 'row', gap: spacing.md, padding: spacing.md, borderRadius: 6, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  place: { color: colors.textDim, fontSize: 15, fontVariant: ['tabular-nums'] },
  what: { flex: 1, gap: spacing.xs },
  text: { color: colors.text, fontSize: 15 },
  state: { fontSize: 13, fontWeight: '600' },
});
