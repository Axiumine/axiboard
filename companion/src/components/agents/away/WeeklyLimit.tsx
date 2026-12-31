// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An agent's Settings › Weekly limit: over it, what you did not ask for does not start.

import { useState } from 'react';
import { Text } from 'react-native';

import { useAgentRead, useAgentRequest } from '@/agents/api';
import { useBlurSave } from '@/agents/away/useBlurSave';
import { ErrorText, Field, Hint, Label } from '@/components/form';
import { Section } from '@/components/project/Section';
import type { AgentProfile } from '@axiboard/shared/agent-profile';
import { AWAY_WORDS } from '@axiboard/shared/agents-away-unattended';
import { styles } from './parts';

function LimitField({ id, saved, online }: { id: string; saved: string; online: boolean }) {
  const { run, error } = useAgentRequest();
  const [bad, setBad] = useState(false);
  const { text, setText, commit } = useBlurSave(saved, (typed) => {
    const tokens = Number(typed.replaceAll(/[\s,]/g, '') || 0);
    const whole = Number.isSafeInteger(tokens) && tokens >= 0;
    setBad(!whole);
    if (whole) return run('set-agent-weekly-limit', [id, tokens]).then((done) => !!done);
  });
  return (
    <>
      <Field value={text} onChangeText={setText} onBlur={commit} onSubmitEditing={commit} editable={online} placeholder={AWAY_WORDS.noLimit} keyboardType="number-pad" maxLength={16} accessibilityLabel={AWAY_WORDS.weeklyLabel} />
      <ErrorText>{bad ? 'That is not a number of tokens.' : error}</ErrorText>
    </>
  );
}

export function WeeklyLimit({ profile }: { profile: AgentProfile }) {
  const read = useAgentRead('get-agent-usage', [profile.id]);
  if (!read.supported && read.online) return null;
  return (
    <Section title={AWAY_WORDS.weekly}>
      <Label>{AWAY_WORDS.weeklyLabel}</Label>
      {read.data ? <LimitField key={profile.id} id={profile.id} saved={read.data.weeklyTokens ? String(read.data.weeklyTokens) : ''} online={read.online} /> : <Text style={styles.note}>{read.error?.message ?? (read.online ? 'Loading…' : 'The computer is not connected.')}</Text>}
      <Hint>{AWAY_WORDS.weeklyText}</Hint>
    </Section>
  );
}
