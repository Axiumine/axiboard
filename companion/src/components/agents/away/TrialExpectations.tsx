// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What must be true at the end of a case, one block for each: a command that passes, a text that is there or not, or a
// reviewer's judgement.

import { View } from 'react-native';

import { useAgentRead } from '@/agents/api';
import { FactoryButton } from '@/components/factory/FactoryButton';
import { Field, Label, SelectRow } from '@/components/form';
import { TRIAL_EXPECTATIONS_MAX, TRIAL_TEXT_MAX, type TrialExpectation } from '@axiboard/shared/agent-trials';
import { startableAgents } from '@axiboard/shared/agents-actions-start';
import { blankExpectation, CHECK_KINDS, checkKindOf, TRIAL_WORDS } from '@axiboard/shared/agents-away-trials';
import { styles } from './parts';

type Of<K> = Extract<TrialExpectation, { kind: K }>;
type Change = (next: TrialExpectation) => void;

function CommandFields({ expected, change }: { expected: Of<'command'>; change: Change }) {
  return (
    <>
      <Field value={expected.command} onChangeText={(command) => change({ ...expected, command })} mono multiline maxLength={TRIAL_TEXT_MAX} placeholder={TRIAL_WORDS.commandPlaceholder} accessibilityLabel={TRIAL_WORDS.command} />
      <Label>
        {TRIAL_WORDS.atMost} … {TRIAL_WORDS.minutes}
      </Label>
      <Field value={expected.minutes ? String(expected.minutes) : ''} onChangeText={(text) => change({ ...expected, minutes: Number(text) })} keyboardType="number-pad" maxLength={2} accessibilityLabel={`${TRIAL_WORDS.atMost} ${TRIAL_WORDS.minutes}`} />
    </>
  );
}

function TextFields({ expected, change }: { expected: Of<'present' | 'absent'>; change: Change }) {
  return (
    <>
      <Field value={expected.text} onChangeText={(text) => change({ ...expected, text })} maxLength={TRIAL_TEXT_MAX} placeholder={TRIAL_WORDS.textPlaceholder} accessibilityLabel={TRIAL_WORDS.text} />
      <Field value={expected.file} onChangeText={(file) => change({ ...expected, file })} mono placeholder={TRIAL_WORDS.filePlaceholder} accessibilityLabel={TRIAL_WORDS.file} />
    </>
  );
}

function ReviewFields({ expected, change }: { expected: Of<'review'>; change: Change }) {
  const agents = startableAgents(useAgentRead('get-agent-profiles', []).data ?? []);
  return (
    <>
      <Field value={expected.criteria} onChangeText={(criteria) => change({ ...expected, criteria })} multiline maxLength={TRIAL_TEXT_MAX} placeholder={TRIAL_WORDS.criteria} accessibilityLabel={TRIAL_WORDS.criteria} />
      <Label>{TRIAL_WORDS.judgedBy}</Label>
      <SelectRow title={TRIAL_WORDS.judgedBy} choices={[{ key: '', label: TRIAL_WORDS.ownCli }, ...agents.map((row) => ({ key: row.id, label: row.name }))]} selected={expected.reviewerId} onSelect={(reviewerId) => change({ ...expected, reviewerId })} />
    </>
  );
}

function Fields({ expected, change }: { expected: TrialExpectation; change: Change }) {
  if (expected.kind === 'command') return <CommandFields expected={expected} change={change} />;
  if (expected.kind === 'review') return <ReviewFields expected={expected} change={change} />;
  return <TextFields expected={expected} change={change} />;
}

export function TrialExpectations({ list, onChange }: { list: readonly TrialExpectation[]; onChange: (list: TrialExpectation[]) => void }) {
  const set = (index: number, next: TrialExpectation) => onChange(list.map((one, other) => (other === index ? next : one)));
  return (
    <>
      <Label>{TRIAL_WORDS.atTheEnd}</Label>
      {list.map((expected, index) => (
        // The lines have no id of their own, and are only added and removed.
        <View key={`${index}:${expected.kind}`} style={styles.row}>
          <SelectRow title={TRIAL_WORDS.whatIsChecked} choices={CHECK_KINDS.map(({ value, label }) => ({ key: value, label }))} selected={expected.kind} onSelect={(kind) => kind !== expected.kind && set(index, blankExpectation(checkKindOf(kind)))} />
          <Fields expected={expected} change={(next) => set(index, next)} />
          {list.length > 1 ? (
            <View style={styles.buttons}>
              <FactoryButton label="Remove" accessibilityLabel={`Remove check ${index + 1}`} onPress={() => onChange(list.filter((_, other) => other !== index))} />
            </View>
          ) : null}
        </View>
      ))}
      {list.length < TRIAL_EXPECTATIONS_MAX ? (
        <View style={styles.buttons}>
          <FactoryButton label={TRIAL_WORDS.addCheck} onPress={() => onChange([...list, blankExpectation('present')])} />
        </View>
      ) : null}
    </>
  );
}
