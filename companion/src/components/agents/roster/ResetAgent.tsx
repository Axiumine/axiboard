// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An agent's Settings › Reset: it starts again as new, after two questions.

import { useContext } from 'react';
import { Alert } from 'react-native';

import { useAgentSend } from '@/agents/api';
import { useOneAtATime } from '@/agents/roster/useAgentCommands';
import type { AgentTabProps } from '@/agents/tabs';
import { dropDraft } from '@/agents/words/drafts';
import { Hint, Label, PrimaryButton } from '@/components/form';
import { Section } from '@/components/project/Section';
import { useCapability } from '@/store/connection';
import { goesToCatalog, RESET_WORDS, resetQuestions, type ResetQuestion } from '@axiboard/shared/agents-roster-settings';
import { PendingTexts } from './TextSetting';

const askReset = ({ title, text, yes }: ResetQuestion, next: () => void): void =>
  Alert.alert(title, text, [
    { text: 'Cancel', style: 'cancel' },
    { text: yes, style: 'destructive', onPress: next },
  ]);

export function ResetAgent({ profile, row }: Pick<AgentTabProps, 'profile' | 'row'>) {
  const supported = useCapability('reset-agent-profile');
  const { busy, send } = useAgentSend();
  const once = useOneAtATime();
  const texts = useContext(PendingTexts);
  if (!supported) return null;
  const isOpen = !!row?.figures.running;
  const reset = () =>
    once(async () => {
      if (!(await send('reset-agent-profile', [profile.id]))) return;
      dropDraft(profile.id);
      Alert.alert(RESET_WORDS.done);
    });
  const toCatalog = goesToCatalog(profile, row);
  const [first, second] = resetQuestions(profile.name, toCatalog);
  const ask = () => {
    // A text still being typed goes first, or leaving its field would write it over what the reset brings back.
    texts.forEach((sendText) => sendText());
    askReset(first, () => askReset(second, reset));
  };
  return (
    <Section title={RESET_WORDS.title}>
      <Label>{RESET_WORDS.label}</Label>
      <Hint>{toCatalog ? RESET_WORDS.catalog : RESET_WORDS.own}</Hint>
      {isOpen ? <Hint>{RESET_WORDS.open}</Hint> : null}
      <PrimaryButton label={RESET_WORDS.button} danger compact busy={busy} disabled={isOpen} onPress={ask} />
    </Section>
  );
}
