// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The computer's global settings through the Link: read with what their fields need, saved one at a time.
import { cliChoices, type CliChoices } from '@axiboard/shared/cli-choices';
import type { DesktopEvent } from '@axiboard/shared/remote/events';
import type { GlobalSettingsInfo, SavedGlobalSettings } from '@axiboard/shared/remote/dto-review';
import { commitField, type CommitResult, type FieldInput, type SaveNote, type SettingsField } from '@axiboard/shared/settings-fields';
import type { Link } from '../../link/link';
import { isList, isRecord } from './guards';

/** A setting saved anywhere, and a CLI that came or went. */
export const SETTINGS_EVENTS: readonly DesktopEvent[] = ['global-settings-changed', 'harnesses-changed'];

export interface SettingsData {
  readonly info: GlobalSettingsInfo;
  /** The CLIs with the models and efforts to pick from (Who does the work). */
  readonly clis: readonly CliChoices[];
}

export type Save = (field: SettingsField, raw: FieldInput) => Promise<CommitResult>;

export const reasonOf = (error: unknown): string => (error instanceof Error && error.message) || 'Not saved';

/** Runs a change and says how it went. */
export async function noted(change: () => Promise<unknown>): Promise<SaveNote> {
  try {
    await change();
    return { saved: true };
  } catch (error) {
    return { error: reasonOf(error) };
  }
}

type CodexModel = Parameters<typeof cliChoices>[1][number];

const isCodexModel = (value: unknown): value is CodexModel => isRecord(value) && typeof value.slug === 'string';

/** Codex's models; without them a model can still be written. */
async function codexModels(link: Link): Promise<CodexModel[]> {
  if (!link.has('get-codex-models')) return [];
  const models = await link.request('get-codex-models').catch(() => []);
  return isList(models) ? models.filter(isCodexModel) : [];
}

export async function readSettings(link: Link): Promise<SettingsData> {
  const info = await link.request('get-global-settings');
  const off = info.values.disabledHarnesses;
  const clis = cliChoices(
    info.options.harnesses.map(({ id }) => ({ id, enabled: !off.includes(id) })),
    await codexModels(link),
  );
  return { info, clis };
}

export async function saveGlobal(link: Link, patch: Record<string, unknown>): Promise<SavedGlobalSettings> {
  const answer = await link.request('set-global-settings', patch);
  if (!answer.ok) throw new Error(answer.error || 'Not saved');
  return answer;
}

/** Saves one setting after the other, each compared with what is in force by then. */
export function createSave(link: Link): Save {
  let last: Promise<unknown> = Promise.resolve();
  return (field, raw) => {
    const run = last.then(async () => commitField(field, raw, await link.request('get-global-settings'), (patch) => saveGlobal(link, patch))).catch((error: unknown): CommitResult => ({ saved: false, error: reasonOf(error) }));
    last = run;
    return run;
  };
}
