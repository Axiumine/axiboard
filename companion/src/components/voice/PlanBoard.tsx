// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The board of the voice with all that it holds: the plan to read whole, its yes
// under its last line, and what else can be done with it. A yes is for the text
// that is here; a step that uses the screen takes another one when its turn
// comes, at the computer or signed by a phone (screen-yes).
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import type { VoiceWholeBoard, VoiceWholePlan } from '@axiboard/shared/remote/dto-voice-plan';
import { useSettled } from '@/components/confirmations/use-settled';
import { FactoryButton } from '@/components/factory/FactoryButton';
import { ErrorText, Field, Hint } from '@/components/form';
import { PlanSteps, type Act } from '@/components/voice/PlanSteps';
import { openGenUi } from '@/genui/store';
import { colors, spacing } from '@/theme';
import { actOnPlan, approvePlan } from '@/voice/plan';
import { sentText, thinkingText, whoWrote } from '@/voice/words';

const LISTS = [
  ['risks', 'What may go wrong'],
  ['touches', 'What it changes'],
  ['alternatives', 'Other ways'],
  ['questions', 'What only you can say'],
] as const;

const NOTES: Readonly<Record<VoiceWholePlan['state'], string>> = {
  proposed: '',
  approved: 'Stop ends the plan. The sessions it started stay at work.',
  paused: 'It waits. The sessions that have started go on to their end, and nothing else begins.',
  done: 'The plan is done.',
  stopped: 'The plan was stopped. The sessions it started are as they were.',
  withdrawn: 'The plan was taken away.',
  expired: 'Nobody answered for half an hour, so this plan can no longer be approved.',
};
const SCREEN = 'A step uses the mouse and the keyboard of the computer. When its turn comes it asks once more: answer at the computer or, for a Mac, on a phone that was let in.';

const usesScreen = ({ steps }: VoiceWholePlan): boolean => steps.some(({ apps }) => apps.length > 0);

function Lists({ plan }: { plan: VoiceWholePlan }) {
  return LISTS.filter(([name]) => plan[name].length).map(([name, title]) => (
    <View key={name} style={styles.list}>
      <Text style={styles.heading}>{title}</Text>
      {plan[name].map((sentence, index) => (
        <Text key={index} style={styles.text} selectable>
          {`• ${sentence}${plan.added.includes(sentence) ? ' (new)' : ''}`}
        </Text>
      ))}
    </View>
  ));
}

function Explained({ explanation: { step, source, isUi } }: { explanation: NonNullable<VoiceWholeBoard['explanation']> }) {
  const title = step === null ? 'The plan explained' : `Step ${step} explained`;
  return (
    <View style={styles.list}>
      <Text style={styles.heading}>{`${title} · the model's words`}</Text>
      {isUi ? (
        <FactoryButton label="Show" accessibilityLabel={`Show: ${title}`} onPress={() => openGenUi({ title, source, sessionId: null })} />
      ) : (
        <Text style={styles.text} selectable>
          {source}
        </Text>
      )}
    </View>
  );
}

/** What the user wants otherwise, in their words. */
function ChangeField({ act, onSent }: { act: Act; onSent: () => void }) {
  const [wanted, setWanted] = useState('');
  const send = () => {
    if (!wanted.trim()) return;
    act({ act: 'change', wanted: wanted.trim() });
    onSent();
  };
  return (
    <View style={styles.list}>
      <Field value={wanted} onChangeText={setWanted} onSubmitEditing={send} maxLength={4000} placeholder="What should be different?" autoFocus accessibilityLabel="What to change in the plan" />
      <FactoryButton label="Change it" disabled={!wanted.trim()} onPress={send} />
    </View>
  );
}

interface FootProps {
  plan: VoiceWholePlan;
  /** Another text is being written. */
  isRewriting: boolean;
  act: Act;
  approve: (mode: 'do-it' | 'guide') => void;
}

function Foot({ plan, isRewriting, act, approve }: FootProps) {
  const { state, whyNoScreen } = plan;
  const settled = useSettled(plan.hash);
  const [isChanging, setChanging] = useState(false);
  const isWaiting = state === 'proposed';
  const isHeld = !settled || isRewriting;
  const canChange = (isWaiting || state === 'paused') && !isRewriting;
  const screen = whyNoScreen ? `The steps that use the screen are yours. ${whyNoScreen}` : SCREEN;
  return (
    <View style={styles.list}>
      {NOTES[state] ? <Hint>{NOTES[state]}</Hint> : null}
      {isWaiting && usesScreen(plan) ? <Hint>{screen}</Hint> : null}
      <View style={styles.buttons}>
        {isWaiting ? <FactoryButton label="Do it" accessibilityLabel="Approve: the computer does it" disabled={isHeld} onPress={() => approve('do-it')} /> : null}
        {isWaiting ? <FactoryButton label="Guide me" accessibilityLabel="Approve: I do it, step by step" disabled={isHeld} onPress={() => approve('guide')} /> : null}
        {state === 'approved' ? <FactoryButton label="Pause" accessibilityLabel="Pause the plan" onPress={() => act({ act: 'pause' })} /> : null}
        {state === 'paused' ? <FactoryButton label="Go on" accessibilityLabel="Go on with the plan" disabled={isHeld} onPress={() => act({ act: 'resume' })} /> : null}
        {isWaiting || state === 'approved' || state === 'paused' ? <FactoryButton danger label={isWaiting ? 'No' : 'Stop'} accessibilityLabel={isWaiting ? 'Say no to the plan' : 'Stop the plan'} onPress={() => act({ act: 'stop' })} /> : null}
        {isWaiting ? <FactoryButton label="Explain" accessibilityLabel="Explain the plan" onPress={() => act({ act: 'explain-all' })} /> : null}
        {canChange ? <FactoryButton label="Change…" accessibilityLabel="Change the plan" onPress={() => setChanging((is) => !is)} /> : null}
      </View>
      {isChanging && canChange ? <ChangeField act={act} onSent={() => setChanging(false)} /> : null}
    </View>
  );
}

/** Someone else to think the task through. The first time for a CLI the computer asks for a yes of its own. */
function Others({ others, act }: { others: VoiceWholeBoard['others']; act: Act }) {
  return (
    <View style={styles.buttons}>
      {others.map(({ provider, label }) => (
        <FactoryButton key={provider} label={`Ask ${label}`} onPress={() => act({ act: 'think-with', provider })} />
      ))}
      <Hint>The task leaves the computer.</Hint>
    </View>
  );
}

export function PlanBoard({ board: { thinking, by, sent, problem, others, plan, explanation } }: { board: VoiceWholeBoard }) {
  const [refused, setRefused] = useState<string | null>(null);
  const say = (doing: Promise<string | null>) => {
    setRefused(null);
    void doing.then(setRefused);
  };
  const act: Act = (what) => say(actOnPlan(what));
  const isRewriting = thinking !== null && thinking.at !== 'explanation';
  const canAskOthers = others.length > 0 && !thinking && (plan ? plan.state === 'proposed' : problem !== null);
  return (
    <>
      {thinking ? (
        <View style={styles.buttons}>
          <Text style={styles.text} accessibilityLiveRegion="polite">
            {thinkingText(thinking, true)}
          </Text>
          <FactoryButton label="Cancel" accessibilityLabel="Cancel the thinking" onPress={() => act({ act: 'cancel-thinking' })} />
        </View>
      ) : null}
      <ErrorText>{problem}</ErrorText>
      {problem ? <FactoryButton label="Try again" accessibilityLabel="Think it through again" onPress={() => act({ act: 'think-again' })} /> : null}
      {plan ? (
        <>
          <Text style={styles.goal} accessibilityRole="header">
            {plan.goal}
          </Text>
          <Hint>{whoWrote(by)}</Hint>
          <PlanSteps plan={plan} act={act} />
          <Lists plan={plan} />
        </>
      ) : null}
      {explanation ? <Explained explanation={explanation} /> : null}
      {canAskOthers ? <Others others={others} act={act} /> : null}
      {thinking?.asks ? null : <Hint>{sentText(sent)}</Hint>}
      {plan ? <Foot key={plan.hash} plan={plan} isRewriting={isRewriting} act={act} approve={(mode) => say(approvePlan(plan, mode))} /> : null}
      <ErrorText>{refused}</ErrorText>
    </>
  );
}

const styles = StyleSheet.create({
  goal: { color: colors.text, fontSize: 17, fontWeight: '600' },
  text: { color: colors.text, fontSize: 15, flexShrink: 1 },
  heading: { color: colors.textDim, fontSize: 13, fontWeight: '600' },
  list: { gap: spacing.xs },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
});
