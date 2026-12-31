// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Ask an agent (the desktop's AskDialog): the agent, the question, the selected text with its secrets masked by the
// computer, where the text goes, and how the agent's session starts.

import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { isStartable, useAskAgents, useCanAsk, useOnline } from '@/agents/ask/reads';
import { useAskForm, type AskAsked } from '@/agents/ask/useAskForm';
import { useHandoff } from '@/agents/handoff';
import { CannotOpen } from '@/components/agents/NotHereYet';
import { ScreenKeyboardSpacer } from '@/components/composer/ScreenKeyboardSpacer';
import { ErrorText, PrimaryButton, formStyles } from '@/components/form';
import { colors } from '@/theme';
import type { AgentProfileRow } from '@axiboard/shared/agent-profile';
import { destinationNote } from '@axiboard/shared/agents-ask-model';
import type { Experience } from '@axiboard/shared/agents-quality-checks';
import { AboutFields, AgentHead, Choices, QuestionField } from './AskFields';

const NOT_CONNECTED = 'The computer is not connected.';

function Form({ asked, agents, rows, experience }: { asked: AskAsked; agents: readonly AgentProfileRow[]; rows: readonly AgentProfileRow[]; experience: Experience }) {
  // The agent asked for is not swapped for another one without a word: the computer says why it cannot start.
  const form = useAskForm(asked, [...agents, ...rows.filter((one) => !isStartable(one))]);
  const { agent } = form;
  // A session that cannot be found is why the button stays off.
  const refused = form.startError ?? form.error ?? (form.hasSession ? form.where.error : null);
  return (
    <KeyboardAvoidingView style={formStyles.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={Platform.OS === 'ios' ? 100 : 0}>
      <ScrollView contentContainerStyle={formStyles.content} keyboardShouldPersistTaps="handled">
        <Stack.Screen options={{ title: `Ask ${agent.name}` }} />
        <AgentHead agents={agents} agent={agent} experience={experience} onPick={form.pickAgent} />
        <QuestionField form={form} />
        <AboutFields form={form} />
        <Choices form={form} />
        {form.preview ? <Text style={styles.note}>{destinationNote(form.preview.provider, form.preview.fromProvider)}</Text> : null}
        {form.online ? null : <Text style={formStyles.warn}>{NOT_CONNECTED}</Text>}
        <ErrorText>{refused}</ErrorText>
        {form.error ? <Link label="Try again" onPress={form.retry} /> : null}
        <PrimaryButton label="Ask" busy={form.busy} disabled={!form.canAsk} onPress={form.submit} />
        <Link label="Cancel" onPress={() => router.back()} />
      </ScrollView>
      <ScreenKeyboardSpacer />
    </KeyboardAvoidingView>
  );
}

function Link({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={styles.link} accessibilityRole="button">
      <Text style={formStyles.link}>{label}</Text>
    </Pressable>
  );
}

function Waiting({ loading, error, reload }: { loading: boolean; error: string | null; reload: () => void }) {
  const online = useOnline();
  return (
    <View style={formStyles.center}>
      {loading ? <ActivityIndicator color={colors.accent} accessibilityLabel="Loading" /> : null}
      {error ? <ErrorText>{error}</ErrorText> : null}
      {error ? <Link label="Try again" onPress={reload} /> : null}
      {online ? null : <Text style={formStyles.empty}>{NOT_CONNECTED}</Text>}
    </View>
  );
}

export function AskScreen({ profileId, sessionId, projectId, actionId }: { profileId?: string; sessionId?: string; projectId?: string; actionId?: string }) {
  const text = useHandoff('ask');
  const supported = useCanAsk();
  const online = useOnline();
  const { rows, startable, experience, loading, read, error, reload } = useAskAgents(sessionId);
  // Once on screen the form stays: who knows the files being read again must not take away what was typed.
  const [shown, setShown] = useState(false);
  const ready = supported && read && (shown || !loading);
  const noneStarts = !shown && !startable.length && !rows.some((one) => one.id === profileId);
  if (ready && !shown && !noneStarts) setShown(true);
  if (!supported && online) return <CannotOpen title="Ask an agent" />;
  if (!ready) return <Waiting loading={loading} error={error?.message ?? null} reload={() => void reload()} />;
  if (!rows.length || noneStarts) {
    return (
      <View style={formStyles.center}>
        <Text style={formStyles.empty}>No agent can start a session yet. Create or approve one in the Agents tab.</Text>
      </View>
    );
  }
  return <Form asked={{ profileId: profileId ?? startable[0]?.id, sessionId, projectId, actionId, text }} agents={startable} rows={rows} experience={experience} />;
}

const styles = StyleSheet.create({
  note: { color: colors.textDim, fontSize: 13, lineHeight: 18 },
  link: { minHeight: 44, justifyContent: 'center', alignItems: 'center' },
});
