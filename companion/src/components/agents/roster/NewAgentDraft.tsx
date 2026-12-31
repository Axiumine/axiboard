// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An agent a model proposed, to correct before it is saved. Leaving it unsaved asks first.

import { router, usePreventRemove } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Alert, ScrollView, View } from 'react-native';

import { useAgentRequest } from '@/agents/api';
import { ScreenKeyboardSpacer } from '@/components/composer/ScreenKeyboardSpacer';
import { ErrorText, Field, formStyles, Label, PrimaryButton } from '@/components/form';
import { useReloadHold } from '@/app-theme/holds';
import { AGENT_INSTRUCTIONS_MAX, AGENT_NAME_MAX, AGENT_ROLE_MAX, type AgentDraft } from '@axiboard/shared/agent-profile';

/** Asks before the proposal is left without being saved. */
function useDiscardQuestion(held: boolean): void {
  useReloadHold(held);
  usePreventRemove(held, ({ repeat }) => {
    Alert.alert('Discard what you wrote and did not save?', undefined, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: repeat },
    ]);
  });
}

export function NewAgentDraft({ draft: proposed }: { draft: AgentDraft }) {
  const [draft, setDraft] = useState(proposed);
  const [made, setMade] = useState<string | null>(null);
  const { busy, error, run } = useAgentRequest();
  useDiscardQuestion(!made);
  useEffect(() => {
    if (made) router.replace({ pathname: '/agents/[id]', params: { id: made, tab: 'settings' } });
  }, [made]);
  const set = (change: AgentDraft) => setDraft((now) => ({ ...now, ...change }));
  const sending = useRef(false);
  const create = async () => {
    if (sending.current) return;
    sending.current = true;
    const profile = await run('create-agent-profile', [draft]);
    sending.current = false;
    if (profile) setMade(profile.id);
  };
  return (
    <View style={formStyles.screen}>
      <ScrollView style={formStyles.screen} contentContainerStyle={formStyles.content} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
        <Label>Name</Label>
        <Field value={draft.name ?? ''} onChangeText={(name) => set({ name })} maxLength={AGENT_NAME_MAX} autoCapitalize="sentences" accessibilityLabel="Name" />
        <Label>What it is for</Label>
        <Field value={draft.role ?? ''} onChangeText={(role) => set({ role })} maxLength={AGENT_ROLE_MAX} autoCapitalize="sentences" accessibilityLabel="What it is for" />
        <Label>Instructions</Label>
        <Field value={draft.instructions ?? ''} onChangeText={(instructions) => set({ instructions })} maxLength={AGENT_INSTRUCTIONS_MAX} multiline mono accessibilityLabel="Instructions" />
        <ErrorText>{error}</ErrorText>
        <PrimaryButton label="Create agent" busy={busy} onPress={() => void create()} />
      </ScrollView>
      <ScreenKeyboardSpacer />
    </View>
  );
}
