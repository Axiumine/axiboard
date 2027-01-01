// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The text of instructions being written and not saved. It is kept by agent, on disk too, so that nothing typed is lost
// when the page is left or the window closes; leaving the agent asks what to do with it.
import { draftDropped, draftNotSaved, draftSaved, draftsIn, draftTyped, type Drafts } from '../../../../shared/src/agents-words-draft';
import { textIn } from '../../../common/unknown-values';
import { ObservableValue } from '../../state/observable';
import { alertOnTarget } from '../../ui/overlay-target';

export const DRAFTS_KEY = 'agentInstructionDrafts';

function stored(): Drafts {
  try {
    return draftsIn(JSON.parse(localStorage.getItem(DRAFTS_KEY) || '{}'));
  } catch {
    return new Map();
  }
}

export const drafts = new ObservableValue<Drafts>(new Map());

/** The text of each agent that is on its way to being saved. */
const saving = new Map<string, string>();

export function loadDrafts(): void {
  drafts.set(stored());
}

function keep(next: Drafts): void {
  if (next === drafts.get()) return;
  drafts.set(next);
  localStorage.setItem(DRAFTS_KEY, JSON.stringify(Object.fromEntries(next)));
}

export function dropDraft(id: string): void {
  keep(draftDropped(drafts.get(), id));
}

/** What was typed; the draft is dropped once it says what is saved again. */
export function setDraft(id: string, text: string, saved: string): void {
  keep(draftTyped(drafts.get(), id, text, { saved, sending: saving.get(id) }));
}

/** Saves the draft of an agent; false, with the reason told, when it was not saved. */
export async function saveDraft(id: string): Promise<boolean> {
  const draft = drafts.get().get(id);
  if (!draft) return true;
  saving.set(id, draft.text);
  const notSaved = (why: string): false => {
    alertOnTarget(`The instructions are not saved.\n${why}`);
    keep(draftNotSaved(drafts.get(), id));
    return false;
  };
  try {
    const answer = await window.api.updateAgentProfile(id, { instructions: draft.text });
    if ('error' in answer) return notSaved(answer.error);
  } catch (error) {
    return notSaved(textIn(error));
  } finally {
    saving.delete(id);
  }
  keep(draftSaved(drafts.get(), id, draft.text));
  return true;
}

/** Whether the agent's page can be left: at once with nothing unsaved, else once the user said what to do with it. */
export async function leaveDraft(id: string, name: string): Promise<boolean> {
  if (!drafts.get().has(id)) return true;
  const choice = await window.api.confirmUnsavedChanges(`the instructions of ${name}`);
  if (choice === 'save') return saveDraft(id);
  if (choice !== 'discard') return false;
  dropDraft(id);
  return true;
}
