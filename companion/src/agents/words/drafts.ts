// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The instructions being written and not saved, kept by agent in the phone's prefs, as the desktop keeps them on disk:
// nothing typed is lost when the page is left or the app closes.

import { Alert } from 'react-native';
import { create } from 'zustand';

import { agentKey, askAgents, readAgentsAgain } from '@/agents/api';
import { queryClient } from '@/remote/query';
import { loadPrefs, savePrefs } from '@/store/prefs';
import type { AgentProfile } from '@axiboard/shared/agent-profile';
import { draftDropped, draftNotSaved, draftSaved, draftsIn, draftTyped, type Drafts } from '@axiboard/shared/agents-words-draft';

const PREFS_KEY = 'agentInstructionDrafts';
const SAVE_TIMEOUT_MS = 60_000;

/** `busy`: the agents whose text is on its way to the computer. */
const useStore = create<{ drafts: Drafts; busy: Readonly<Record<string, boolean>> }>(() => ({ drafts: draftsIn(loadPrefs()[PREFS_KEY]), busy: {} }));

/** The text of each agent that is on its way to being saved. */
const saving = new Map<string, string>();

const current = (): Drafts => useStore.getState().drafts;

export const hasDraft = (id: string): boolean => current().has(id);

export const useDraft = (id: string) => useStore((state) => state.drafts.get(id));
export const useDraftBusy = (id: string): boolean => useStore((state) => !!state.busy[id]);

function keep(next: Drafts): void {
  if (next === current()) return;
  useStore.setState({ drafts: next });
  savePrefs({ [PREFS_KEY]: Object.fromEntries(next) });
}

export const dropDraft = (id: string): void => keep(draftDropped(current(), id));

export const setDraft = (id: string, text: string, saved: string): void => keep(draftTyped(current(), id, text, { saved, sending: saving.get(id) }));

const setBusy = (id: string, busy: boolean): void => useStore.setState((state) => ({ busy: { ...state.busy, [id]: busy } }));

/** The computer's answer is on screen at once, without the old text showing while it is read again. */
export const showProfile = (profile: AgentProfile): void => {
  queryClient.setQueryData(agentKey('get-agent-profile', [profile.id]), profile);
};

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** One write of the draft at a time: false while another is on its way. */
async function sendDraft(id: string, text: string, write: () => Promise<void>, failed: string): Promise<boolean> {
  if (useStore.getState().busy[id]) return false;
  setBusy(id, true);
  try {
    await write();
    return true;
  } catch (error) {
    Alert.alert(failed, messageOf(error));
    keep(draftNotSaved(current(), id));
    return false;
  } finally {
    saving.delete(id);
    setBusy(id, false);
    readAgentsAgain();
  }
}

/** Saves the draft of an agent; false, with the reason told, when it was not saved. */
export async function saveDraft(id: string): Promise<boolean> {
  const draft = current().get(id);
  if (!draft) return true;
  return sendDraft(
    id,
    draft.text,
    async () => {
      saving.set(id, draft.text);
      showProfile(await askAgents('update-agent-profile', [id, { instructions: draft.text }], { timeoutMs: SAVE_TIMEOUT_MS }));
      keep(draftSaved(current(), id, draft.text));
    },
    'The instructions are not saved.',
  );
}

/** The draft waits as a proposal instead of being saved. */
export async function tryDraftFirst(id: string): Promise<void> {
  const draft = current().get(id);
  if (!draft) return;
  await sendDraft(
    id,
    draft.text,
    async () => {
      await askAgents('propose-agent-instructions', [id, draft.text], { timeoutMs: SAVE_TIMEOUT_MS });
      // Typed on while it was going: that stays a draft.
      if (current().get(id)?.text === draft.text) dropDraft(id);
    },
    'That did not work',
  );
}
