// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The steps of the voice's plan, each with all the user approves of it and what
// they can do with it now. The words are the computer's (views/voice/board).
import { router, type Href } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import type { VoicePlanRemoteAct, VoiceWholePlan, VoiceWholeStep } from '@axiboard/shared/remote/dto-voice-plan';
import { FactoryButton } from '@/components/factory/FactoryButton';
import { Hint } from '@/components/form';
import { colors, spacing } from '@/theme';

const MARKS: Readonly<Record<string, string>> = { deletes: 'Deletes', moves: 'Moves', overwrites: 'Overwrites', publishes: 'Sends or publishes', unsure: 'May change things' };
const STATES: Readonly<Record<VoiceWholeStep['state'], string>> = { waiting: '', running: 'At work', done: 'Done', failed: 'Not done', stopped: 'Stopped' };
const SESSION_STATES: Readonly<Record<string, string>> = { starting: 'Starting', working: 'At work', waiting: 'Waits for you', awaiting: 'Awaiting', idle: 'Finished', exited: 'Ended', closed: 'Closed' };
const OPEN = new Set<VoiceWholePlan['state']>(['proposed', 'approved', 'paused']);

export type Act = (act: VoicePlanRemoteAct) => void;

interface StepProps {
  plan: VoiceWholePlan;
  step: VoiceWholeStep;
  /** From 1. */
  place: number;
  act: Act;
}

/** What the user can do with a step now. */
function StepButtons({ plan, step, place, act }: StepProps) {
  if (!OPEN.has(plan.state) || step.state === 'done') return null;
  const hasFailed = step.state === 'failed';
  const onThis = (what: 'step-done' | 'remove-step') => () => act({ act: what, plan: { id: plan.id, revision: plan.revision, hash: plan.hash }, stepId: step.id });
  return (
    <View style={styles.buttons}>
      {step.isYours || hasFailed ? <FactoryButton label="Done" accessibilityLabel={`Step ${place} is done`} onPress={onThis('step-done')} /> : null}
      {hasFailed && !step.isYours ? <FactoryButton label="Try again" accessibilityLabel={`Try step ${place} again`} onPress={() => act({ act: 'try-again' })} /> : null}
      <FactoryButton label="Explain" accessibilityLabel={`Explain step ${place}`} onPress={() => act({ act: 'explain', step: place })} />
      {plan.steps.length > 1 && step.state !== 'running' ? <FactoryButton label="Take out" accessibilityLabel={`Take out step ${place}`} onPress={onThis('remove-step')} /> : null}
    </View>
  );
}

function Session({ session: { details, sessionId, state } }: { session: VoiceWholeStep['sessions'][number] }) {
  return (
    <View style={styles.session}>
      {sessionId ? (
        <View style={styles.buttons}>
          <Text style={styles.tag}>{SESSION_STATES[String(state)] ?? state}</Text>
          <FactoryButton label="Open" accessibilityLabel="Open the session" onPress={() => router.push(`/session/${encodeURIComponent(sessionId)}` as Href)} />
        </View>
      ) : null}
      {details.map(({ label, value }, index) => (
        <View key={index}>
          <Hint>{label}</Hint>
          <Text style={styles.text} selectable>
            {value}
          </Text>
        </View>
      ))}
    </View>
  );
}

function Step(props: StepProps) {
  const { step, place } = props;
  const { text, marks, apps, never, state, isYours, isNew, note, sessions } = step;
  const tags = [STATES[state], isYours ? 'Yours to do, at the computer' : '', isNew ? 'New' : '', ...marks.map((mark) => MARKS[mark] ?? mark), ...apps.map((app) => `Uses the screen of “${app}”`)].filter(Boolean);
  return (
    <View style={[styles.step, (isYours || state === 'running') && styles.now]}>
      <Text style={styles.text} selectable>
        {`${place}. ${text}`}
      </Text>
      {tags.length ? <Text style={[styles.tag, state === 'failed' && { color: colors.danger }]}>{tags.join(' · ')}</Text> : null}
      {never.map(({ app, why }) => (
        <Hint key={app}>{`Axiboard never uses “${app}”: this step is yours. ${why}`}</Hint>
      ))}
      {note ? <Hint>{note}</Hint> : null}
      <StepButtons {...props} />
      {sessions.length ? <Text style={styles.heading}>{sessions.length === 1 ? 'It starts a session' : `It starts ${sessions.length} sessions, together`}</Text> : null}
      {sessions.map((session, index) => (
        <Session key={index} session={session} />
      ))}
    </View>
  );
}

export function PlanSteps({ plan, act }: { plan: VoiceWholePlan; act: Act }) {
  return (
    <>
      {plan.steps.map((step, index) => (
        <Step key={step.id} plan={plan} step={step} place={index + 1} act={act} />
      ))}
      {plan.gone.length ? <Text style={styles.heading}>No longer in the plan</Text> : null}
      {plan.gone.map((text, index) => (
        <Text key={index} style={styles.gone}>
          {text}
        </Text>
      ))}
    </>
  );
}

const styles = StyleSheet.create({
  step: { gap: spacing.xs, padding: spacing.md, borderRadius: 6, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  now: { borderColor: colors.accent },
  text: { color: colors.text, fontSize: 15 },
  tag: { color: colors.textDim, fontSize: 13, fontWeight: '600' },
  heading: { color: colors.textDim, fontSize: 13, fontWeight: '600', marginTop: spacing.xs },
  gone: { color: colors.textFaint, fontSize: 15, textDecorationLine: 'line-through' },
  session: { gap: spacing.xs, padding: spacing.sm, borderRadius: 6, backgroundColor: colors.surface },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm, marginTop: spacing.xs },
});
