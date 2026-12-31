// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Instructions tab: the text the agent's sessions receive, saved with Save, and the history of its versions.

import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View, type TextInputProps } from 'react-native';

import type { AgentTabProps } from '@/agents/tabs';
import { dropDraft, saveDraft, setDraft, tryDraftFirst, useDraft, useDraftBusy } from '@/agents/words/drafts';
import { ActivityButton } from '@/components/activity/ActivityParts';
import { Field, Hint, PrimaryButton } from '@/components/form';
import { ON_COMPUTER } from '@/shell/words';
import { useConnection } from '@/store/connection';
import { spacing } from '@/theme';
import { AGENT_INSTRUCTIONS_MAX } from '@axiboard/shared/agent-profile';
import { CLI_GUIDES } from '@axiboard/shared/agents-words-context';
import { ExactTextSheet } from './ContextPreview';
import { InstructionsHistory } from './InstructionsHistory';
import { InstructionsProposal } from './InstructionsProposal';
import { words } from './parts';

/** Cmd or Ctrl with S saves, in Axiboard Remote. */
const saveOnKey =
  (id: string): NonNullable<TextInputProps['onKeyPress']> =>
  (event) => {
    const { key, metaKey, ctrlKey } = event.nativeEvent as { key: string; metaKey?: boolean; ctrlKey?: boolean };
    if (!ON_COMPUTER || key !== 's' || !(metaKey || ctrlKey)) return;
    event.preventDefault();
    void saveDraft(id);
  };

/** Save, and what else can be done with a text that is not saved. */
function DraftButtons({ id, isDirty }: { id: string; isDirty: boolean }) {
  const busy = useDraftBusy(id);
  const online = useConnection((s) => s.status.state === 'online');
  return (
    <>
      {online ? null : <Text style={words.warn}>The computer is not connected. What you write is kept here.</Text>}
      <PrimaryButton label="Save" busy={busy} disabled={!isDirty || !online} onPress={() => void saveDraft(id)} />
      {isDirty ? (
        <>
          <View style={words.buttons}>
            <ActivityButton label="Discard" disabled={busy} onPress={() => dropDraft(id)} />
            <ActivityButton label="Try it first" disabled={busy || !online} onPress={() => void tryDraftFirst(id)} />
          </View>
          <Hint>Try it first keeps the text as a proposal: run the trials on it before you accept it.</Hint>
        </>
      ) : null}
    </>
  );
}

export function InstructionsTab({ profile }: AgentTabProps) {
  const draft = useDraft(profile.id);
  const [sheet, setSheet] = useState<'history' | 'exact' | null>(null);
  const text = draft?.text ?? profile.instructions;
  const isDirty = text !== profile.instructions;
  // Saved from elsewhere, or restored, since this draft was begun.
  const isStale = isDirty && !!draft && draft.base !== profile.instructions;
  return (
    <ScrollView contentContainerStyle={{ paddingBottom: 48 }} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
      <InstructionsProposal agent={profile} />
      <View style={styles.editor}>
        <Text style={words.meta} accessibilityLiveRegion="polite">
          {isDirty ? 'Unsaved changes' : `Saved · version ${profile.revision}`}
        </Text>
        {isStale ? (
          <Text style={words.warn} accessibilityRole="alert">
            The saved instructions changed after you began: Save replaces them with yours, Discard shows them.
          </Text>
        ) : null}
        <Field
          accessibilityLabel="Instructions"
          multiline
          maxLength={AGENT_INSTRUCTIONS_MAX}
          autoCapitalize="sentences"
          placeholder={`Who this agent is, how it works, what it never does. It is added to what the CLI already reads: ${CLI_GUIDES[profile.cli]} and the project stay as they are.`}
          value={text}
          onChangeText={(value) => setDraft(profile.id, value, profile.instructions)}
          onKeyPress={saveOnKey(profile.id)}
          style={styles.text}
        />
        <Hint>
          {text.length.toLocaleString('en-US')} of {AGENT_INSTRUCTIONS_MAX.toLocaleString('en-US')} characters · used by the sessions started from now on
        </Hint>
        <DraftButtons id={profile.id} isDirty={isDirty} />
        <View style={words.buttons}>
          <ActivityButton label="History" onPress={() => setSheet('history')} />
          <ActivityButton label="See the exact text" onPress={() => setSheet('exact')} />
        </View>
      </View>
      <InstructionsHistory agent={profile} visible={sheet === 'history'} onClose={() => setSheet(null)} />
      <ExactTextSheet agent={profile} visible={sheet === 'exact'} onClose={() => setSheet(null)} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  editor: { padding: spacing.lg, gap: spacing.sm },
  text: { minHeight: 220, maxHeight: 360 },
});
