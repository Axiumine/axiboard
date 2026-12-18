// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The settings form as text the user edits (a draft), and the patch it makes: only the fields the user changed.
import { defaultFolderSettings } from '../../../common/factory/settings';
import type { FactorySettings, FolderSettings } from '../../../common/factory/types';

export interface FolderDraft {
  checkCommand: string;
  setupCommand: string;
  baseBranch: string;
  commitStyle: FolderSettings['commitStyle'];
  /** One glob a line. */
  protectedPaths: string;
}

export interface Draft {
  defaultFolder: string;
  issueLabel: string;
  /** Comma separated. */
  trustedBots: string;
  concurrency: string;
  maxRounds: string;
  dailyJobs: string;
  quotaPausePercent: string;
  runWithoutQuota: boolean;
  anyHours: boolean;
  hoursFrom: string;
  hoursTo: string;
  models: FactorySettings['models'];
  judgeUsd: string;
  buildUsd: string;
  folders: Record<string, FolderDraft>;
}

/** The form of one folder: what the settings hold for it, or the defaults. */
export function folderDraftOf(settings: FactorySettings, folder: string): FolderDraft {
  const held = settings.folders[folder] ?? defaultFolderSettings();
  return { ...held, protectedPaths: held.protectedPaths.join('\n') };
}

/** The form for `settings`, with a block for each of `folders` (the project's git folders). */
export function draftOf(settings: FactorySettings, folders: readonly string[]): Draft {
  return {
    defaultFolder: settings.defaultFolder ?? '',
    issueLabel: settings.issueLabel,
    trustedBots: settings.trustedBots.join(', '),
    concurrency: String(settings.concurrency),
    maxRounds: String(settings.maxRounds),
    dailyJobs: String(settings.dailyJobs),
    quotaPausePercent: String(settings.quotaPausePercent),
    runWithoutQuota: settings.runWithoutQuota,
    anyHours: settings.hours === null,
    hoursFrom: String(settings.hours?.from ?? 9),
    hoursTo: String(settings.hours?.to ?? 18),
    models: settings.models,
    judgeUsd: String(settings.budgets.judgeUsd),
    buildUsd: String(settings.budgets.buildUsd),
    folders: Object.fromEntries(folders.map(folder => [folder, folderDraftOf(settings, folder)])),
  };
}

/** A number typed in a box; undefined for a blank or a word. */
function finite(text: string): number | undefined {
  const trimmed = text.trim();
  const value = Number(trimmed);
  return trimmed !== '' && Number.isFinite(value) ? value : undefined;
}

const lines = (text: string): string[] => text.split('\n').map(line => line.trim()).filter(Boolean);

function folderValue(draft: FolderDraft): FolderSettings {
  return { ...draft, protectedPaths: lines(draft.protectedPaths) };
}

function hoursValue(draft: Draft): FactorySettings['hours'] | undefined {
  if (draft.anyHours) return null;
  const from = finite(draft.hoursFrom);
  const to = finite(draft.hoursTo);
  return from === undefined || to === undefined ? undefined : { from, to };
}

function budgetsValue(draft: Draft): FactorySettings['budgets'] | undefined {
  const judgeUsd = finite(draft.judgeUsd);
  const buildUsd = finite(draft.buildUsd);
  return judgeUsd === undefined || buildUsd === undefined ? undefined : { judgeUsd, buildUsd };
}

/** What a draft says, field by field; a field with nothing usable in it says nothing. */
function valuesOf(draft: Draft): Partial<Record<keyof FactorySettings, unknown>> {
  const values: Partial<Record<keyof FactorySettings, unknown>> = {
    defaultFolder: draft.defaultFolder || undefined,
    issueLabel: draft.issueLabel.trim() || undefined,
    trustedBots: draft.trustedBots.split(',').map(bot => bot.trim()).filter(Boolean),
    concurrency: finite(draft.concurrency),
    maxRounds: finite(draft.maxRounds),
    dailyJobs: finite(draft.dailyJobs),
    quotaPausePercent: finite(draft.quotaPausePercent),
    runWithoutQuota: draft.runWithoutQuota,
    hours: hoursValue(draft),
    models: draft.models,
    budgets: budgetsValue(draft),
  };
  return values;
}

const differs = (a: unknown, b: unknown): boolean => JSON.stringify(a) !== JSON.stringify(b);

/** The folders whose block changed, with the folders the settings already hold. */
function foldersPatch(before: Draft, after: Draft, current: FactorySettings): Partial<FactorySettings> {
  const changed = Object.entries(after.folders)
    .filter(([folder, one]) => differs(one, before.folders[folder]))
    .map(([folder, one]) => [folder, folderValue(one)] as const);
  return changed.length === 0 ? {} : { folders: { ...current.folders, ...Object.fromEntries(changed) } };
}

/**
 * The patch that takes the settings from `before` (the draft as it was loaded or last saved) to `after`: the
 * fields that differ.
 */
export function settingsPatch(before: Draft, after: Draft, current: FactorySettings): Partial<FactorySettings> {
  const was = valuesOf(before);
  const now = valuesOf(after);
  const patch: Record<string, unknown> = {};
  for (const key of Object.keys(now) as (keyof FactorySettings)[]) {
    if (now[key] !== undefined && differs(now[key], was[key])) patch[key] = now[key];
  }
  return { ...(patch as Partial<FactorySettings>), ...foldersPatch(before, after, current) };
}
