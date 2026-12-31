// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Leaving an agent's page with instructions written and not saved asks what to do with them.

import { usePreventRemove } from 'expo-router';
import { Alert, Platform } from 'react-native';

import { dropDraft, hasDraft, saveDraft, useDraft } from '@/agents/words/drafts';
import type { AgentProfile } from '@axiboard/shared/agent-profile';

type Saved = Pick<AgentProfile, 'name' | 'instructions'>;

/** Android cuts a title after two lines, so there the question is read in the message. */
const asked = (question: string, detail: string): [string, string] => (Platform.OS === 'android' ? ['Unsaved changes', `${question}\n\n${detail}`] : [question, detail]);

export function useAskOnLeave(id: string, profile: Saved | null | undefined): void {
  const draft = useDraft(id);
  const isDirty = !!profile && !!draft && draft.text !== profile.instructions;
  usePreventRemove(isDirty, ({ repeat }) => {
    // Let go just now, with the agent: there is nothing left to ask about.
    if (!hasDraft(id)) return repeat();
    Alert.alert(...asked(`Do you want to save the changes you made to the instructions of ${profile?.name}?`, "Your changes will be lost if you don't save them."), [
      { text: 'Save', onPress: () => void saveDraft(id).then((saved) => (saved ? repeat() : undefined)) },
      {
        text: "Don't Save",
        style: 'destructive',
        onPress: () => {
          dropDraft(id);
          repeat();
        },
      },
      { text: 'Cancel', style: 'cancel' },
    ]);
  });
}
