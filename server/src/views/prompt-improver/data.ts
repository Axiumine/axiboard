// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The prompt improver through the engine: improve a session's prompt, stop it, and its settings.
import { canImprove } from '@axiboard/shared/prompt-improver-button';
import type { ImproverMode, PromptImproverSettings } from '@axiboard/shared/prompt-improver-model';
import { checkPrompt } from '@axiboard/shared/prompt-improver-model';
import type { Params } from '@axiboard/shared/remote/contract';
import type { ImproveResult, PromptImproverInfo } from '@axiboard/shared/remote/dto-review';
import type { Link } from '../../link/link';
import { act } from '../../ui/act';

export type SettingsChanges = Params<'set-prompt-improver-settings'>[0];

export const readImprover = (link: Link): Promise<PromptImproverInfo> => act(link, 'get-prompt-improver-settings');

/** Changes some settings (the rest stay); `template: null` is the default prompt again. */
export async function saveImprover(link: Link, changes: SettingsChanges): Promise<PromptImproverSettings> {
  return (await act(link, 'set-prompt-improver-settings', changes)).settings;
}

export interface Asked {
  readonly sessionId: string;
  readonly text: string;
  readonly mode?: ImproverMode;
  readonly runtime?: string | null | undefined;
}

/** Improves the text for a session; `{ ok: false, cancelled }` when it was stopped. */
export async function improvePrompt(link: Link, asked: Asked): Promise<ImproveResult> {
  const checked = checkPrompt(asked.text);
  if (!checked.ok) return { ok: false, error: String(checked.error) };
  const options = { ...(asked.mode ? { mode: asked.mode } : {}), ...(asked.runtime ? { runtime: asked.runtime } : {}) };
  return link.request('improve-prompt', asked.sessionId, asked.text, options);
}

/** Stops a run for a session; nothing when there is none. */
export async function cancelImprovement(link: Link, sessionId: string): Promise<void> {
  await link.request('cancel-prompt-improvement', sessionId).catch(() => {});
}

/** Whether the improver can take this session's prompt, on an engine that has it. */
export function offersImprover(link: Link, session: { type?: string | null; runtime?: string | null }, info: PromptImproverInfo | undefined): boolean {
  return link.has('improve-prompt') && canImprove(session, info?.settings);
}
