// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The text of instructions being written and not saved. It is kept by agent, on disk too, so that nothing typed is lost
// when the page is left or the window closes; leaving the agent asks what to do with it.
import { textIn } from '../../../common/unknown-values';
import { ObservableValue } from '../../state/observable';
import { alertOnTarget } from '../../ui/overlay-target';

export interface Draft {
  text: string;
  /** The saved instructions it began from. */
  base: string;
}

export const DRAFTS_KEY = 'agentInstructionDrafts';

const isDraft = (value: unknown): value is Draft => !!value && typeof value === 'object' && 'text' in value && typeof value.text === 'string' && 'base' in value && typeof value.base === 'string';

function stored(): ReadonlyMap<string, Draft> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(DRAFTS_KEY) || '{}');
    return new Map(Object.entries<unknown>(saved && typeof saved === 'object' ? { ...saved } : {}).filter((entry): entry is [string, Draft] => isDraft(entry[1])));
  } catch {
    return new Map();
  }
}

export const drafts = new ObservableValue<ReadonlyMap<string, Draft>>(new Map());

/** The text of each agent that is on its way to being saved. */
const saving = new Map<string, string>();

export function loadDrafts(): void {
  drafts.set(stored());
}

function keep(next: ReadonlyMap<string, Draft>): void {
  drafts.set(next);
  localStorage.setItem(DRAFTS_KEY, JSON.stringify(Object.fromEntries(next)));
}

export function dropDraft(id: string): void {
  if (!drafts.get().has(id)) return;
  const next = new Map(drafts.get());
  next.delete(id);
  keep(next);
}

/** What was typed; the draft is dropped once it says what is saved again. */
export function setDraft(id: string, text: string, saved: string): void {
  // While another text is being saved, what is saved now is about to change: what is typed stays a draft.
  if (text === saved && (saving.get(id) ?? saved) === saved) {
    dropDraft(id);
    return;
  }
  const base = drafts.get().get(id)?.base ?? saved;
  keep(new Map(drafts.get()).set(id, { text, base }));
}

/** Saves the draft of an agent; false, with the reason told, when it was not saved. */
export async function saveDraft(id: string): Promise<boolean> {
  const draft = drafts.get().get(id);
  if (!draft) return true;
  saving.set(id, draft.text);
  try {
    const answer = await window.api.updateAgentProfile(id, { instructions: draft.text });
    if ('error' in answer) throw new Error(answer.error);
  } catch (error) {
    alertOnTarget(`The instructions are not saved.\n${textIn(error)}`);
    // Typed back to what is still saved, while it was being tried.
    const left = drafts.get().get(id);
    if (left?.text === left?.base) dropDraft(id);
    return false;
  } finally {
    saving.delete(id);
  }
  // Typed on while it was being saved: that stays a draft.
  const now = drafts.get().get(id);
  if (now?.text === draft.text) dropDraft(id);
  else if (now) keep(new Map(drafts.get()).set(id, { text: now.text, base: draft.text }));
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
