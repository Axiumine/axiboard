// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The settings form as text the user edits (a draft), and the patch it makes: only the fields the user changed.
import { RULE_NUMBERS, RULE_SWITCHES, rulesDraftOf, rulesOf } from './factory-rules';
import type { RulesDraft } from './factory-rules';
import { PROVIDER_STAGES, defaultFolderSettings, maxConcurrencyOf } from './factory-settings';
import type { FactoryRules, FactorySettings, FolderSettings, FolderView, ProviderStage, StageProvider } from './factory-types';

/** The concurrency above which the form warns that more jobs at once use more quota and more of the computer. */
const CONCURRENCY_WARNING = 3;

interface FolderDraft {
  checkCommand: string;
  setupCommand: string;
  baseBranch: string;
  commitStyle: FolderSettings['commitStyle'];
  worktreeGraph: boolean;
  leaveLockFilesOut?: boolean;
  askOnTestRemoval?: boolean;
  screenshotCommand?: string;
  /** One glob a line. */
  protectedPaths: string;
}

interface Draft {
  defaultFolder: string;
  issueLabel: string;
  /** Comma separated. */
  trustedBots: string;
  concurrency: string;
  /** The highest the concurrency may be. */
  maxConcurrency: string;
  /** The machine room: blank while the engine's own values hold. */
  maxLoadPerCpu: string;
  minFreeMemoryMb: string;
  gantt: boolean;
  maxRounds: string;
  dailyJobs: string;
  quotaPausePercent: string;
  runWithoutQuota: boolean;
  anyHours: boolean;
  hoursFrom: string;
  hoursTo: string;
  models: FactorySettings['models'];
  /** Who runs each stage: a stage left out runs on Claude Code. */
  providers: Partial<Record<ProviderStage, StageProvider>>;
  /** The model of each stage that runs on Codex or OpenCode. */
  providerModels: Partial<Record<ProviderStage, string>>;
  judgeUsd: string;
  buildUsd: string;
  rules: RulesDraft;
  folders: Record<string, FolderDraft>;
}

/**
 * The paths of a folder's list that are the user's own: the built-in ones (always on, listed apart) are left out, also from a
 * saved list that still holds them. Until the engine says which are built in, the whole list is the user's.
 */
function ownPaths(held: readonly string[], builtIn: readonly string[] | undefined): readonly string[] {
  return builtIn === undefined ? held : held.filter((path) => !builtIn.includes(path));
}

/**
 * The form of one folder: what the settings hold for it, or the defaults. The base branch and the check command the
 * factory found by itself (`view`) are blank: a blank field means automatic.
 */
function folderDraftOf(settings: FactorySettings, folder: string, view?: FolderView): FolderDraft {
  const held = settings.folders[folder] ?? defaultFolderSettings();
  return {
    ...held,
    baseBranch: view?.baseAuto ? '' : held.baseBranch,
    checkCommand: view?.checkAuto ? '' : held.checkCommand,
    protectedPaths: ownPaths(held.protectedPaths, view?.builtInPaths).join('\n'),
  };
}

/** The block of `folder` in a draft: a folder the draft was made without starts from what the settings hold. */
function folderBlock(draft: Draft, settings: FactorySettings, folder: string, view?: FolderView): FolderDraft {
  return draft.folders[folder] ?? folderDraftOf(settings, folder, view);
}

/** Who runs each stage and on which model, none for a settings that holds none. */
function providerDraftOf(settings: FactorySettings): Pick<Draft, 'providers' | 'providerModels'> {
  return { providers: settings.providers ?? {}, providerModels: settings.providerModels ?? {} };
}

/** The form for `settings`, with a block for each of `folders` (the project's git folders, `views` what the factory found in them). */
function draftOf(settings: FactorySettings, folders: readonly string[], views: readonly FolderView[] = []): Draft {
  return {
    defaultFolder: settings.defaultFolder ?? '',
    issueLabel: settings.issueLabel,
    trustedBots: settings.trustedBots.join(', '),
    concurrency: String(settings.concurrency),
    maxConcurrency: String(maxConcurrencyOf(settings)),
    maxLoadPerCpu: settings.resources === undefined ? '' : String(settings.resources.maxLoadPerCpu),
    minFreeMemoryMb: settings.resources === undefined ? '' : String(settings.resources.minFreeMemoryMb),
    gantt: settings.gantt !== false,
    maxRounds: String(settings.maxRounds),
    dailyJobs: String(settings.dailyJobs),
    quotaPausePercent: String(settings.quotaPausePercent),
    runWithoutQuota: settings.runWithoutQuota,
    anyHours: settings.hours === null,
    hoursFrom: String(settings.hours?.from ?? 9),
    hoursTo: String(settings.hours?.to ?? 18),
    models: settings.models,
    ...providerDraftOf(settings),
    judgeUsd: String(settings.budgets.judgeUsd),
    buildUsd: String(settings.budgets.buildUsd),
    rules: rulesDraftOf(settings),
    folders: Object.fromEntries(
      folders.map((folder) => [
        folder,
        folderDraftOf(
          settings,
          folder,
          views.find((view) => view.path === folder),
        ),
      ]),
    ),
  };
}

/** A number typed in a box; undefined for a blank or a word. A comma is a decimal point: the keyboard of a phone types it so in many languages. */
function finite(text: string): number | undefined {
  const trimmed = text.trim();
  const value = Number(trimmed.replace(',', '.'));
  return trimmed !== '' && Number.isFinite(value) ? value : undefined;
}

const lines = (text: string): string[] =>
  text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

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

/** A record of the stages in the order the settings list them, so that two with the same content compare equal. */
function inStageOrder<T>(record: Partial<Record<ProviderStage, T>>): Partial<Record<ProviderStage, T>> {
  return Object.fromEntries(PROVIDER_STAGES.flatMap((stage) => (record[stage] === undefined ? [] : [[stage, record[stage]]])));
}

/** What a draft says, field by field; a field with nothing usable in it says nothing. */
function valuesOf(draft: Draft): Partial<Record<keyof FactorySettings, unknown>> {
  return {
    defaultFolder: draft.defaultFolder,
    issueLabel: draft.issueLabel.trim() || undefined,
    trustedBots: draft.trustedBots
      .split(',')
      .map((bot) => bot.trim())
      .filter(Boolean),
    concurrency: finite(draft.concurrency),
    maxConcurrency: finite(draft.maxConcurrency),
    gantt: draft.gantt,
    maxRounds: finite(draft.maxRounds),
    dailyJobs: finite(draft.dailyJobs),
    quotaPausePercent: finite(draft.quotaPausePercent),
    runWithoutQuota: draft.runWithoutQuota,
    hours: hoursValue(draft),
    models: draft.models,
    providers: inStageOrder(draft.providers),
    providerModels: inStageOrder(draft.providerModels),
    budgets: budgetsValue(draft),
  };
}

const differs = (a: unknown, b: unknown): boolean => JSON.stringify(a) !== JSON.stringify(b);

/** The text fields of the form, by the name the form gives them. */
type TextField = 'issueLabel' | 'concurrency' | 'maxConcurrency' | 'maxLoadPerCpu' | 'minFreeMemoryMb' | 'maxRounds' | 'dailyJobs' | 'quotaPausePercent' | 'judgeUsd' | 'buildUsd';
const FIELD_NAMES: Readonly<Record<TextField, string>> = {
  issueLabel: 'Issue label',
  concurrency: 'Concurrency',
  maxConcurrency: 'Highest concurrency',
  maxLoadPerCpu: 'Highest load per CPU',
  minFreeMemoryMb: 'Lowest free memory',
  maxRounds: 'Max rounds',
  dailyJobs: 'Daily jobs',
  quotaPausePercent: 'Quota pause',
  judgeUsd: 'Judge budget',
  buildUsd: 'Build budget',
};
/** The fields a save leaves as they were when they are blank, in the order of the form. */
const BLANK_KEYS: readonly TextField[] = ['issueLabel', 'concurrency', 'maxConcurrency', 'maxLoadPerCpu', 'minFreeMemoryMb', 'maxRounds', 'dailyJobs', 'quotaPausePercent', 'judgeUsd', 'buildUsd'];

/** Whether a field of the form says nothing a save can use: a blank label, a blank or a word where a number goes. */
const unusable = (draft: Draft, key: TextField): boolean => (key === 'issueLabel' ? draft.issueLabel.trim() === '' : finite(draft[key]) === undefined);

/** The fields of the form that were left blank or are no number: a save keeps the value they have (that is no value), and the form says so. */
function blankFields(draft: Draft): string[] {
  const blank = BLANK_KEYS.filter((key) => unusable(draft, key)).map((key) => FIELD_NAMES[key]);
  const hours = !draft.anyHours && (finite(draft.hoursFrom) === undefined || finite(draft.hoursTo) === undefined);
  const rules = RULE_NUMBERS.filter(({ key }) => finite(draft.rules[key]) === undefined).map(({ label }) => label);
  return [...blank, ...(hours ? ['Hours'] : []), ...rules];
}

/** The machine room, when one of its two fields changed: a blank field keeps the value the settings hold. */
function resourcesPatch(before: Draft, after: Draft, current: FactorySettings): Partial<FactorySettings> {
  if (before.maxLoadPerCpu === after.maxLoadPerCpu && before.minFreeMemoryMb === after.minFreeMemoryMb) return {};
  const maxLoadPerCpu = finite(after.maxLoadPerCpu) ?? current.resources?.maxLoadPerCpu;
  const minFreeMemoryMb = finite(after.minFreeMemoryMb) ?? current.resources?.minFreeMemoryMb;
  return maxLoadPerCpu === undefined || minFreeMemoryMb === undefined ? {} : { resources: { maxLoadPerCpu, minFreeMemoryMb } };
}

/** The rules, when one changed: a blank number keeps the value the settings hold. */
function rulesPatch(before: Draft, after: Draft, current: FactorySettings): Partial<FactorySettings> {
  if (!differs(before.rules, after.rules)) return {};
  const rules: FactoryRules = rulesOf(current);
  for (const { key } of RULE_NUMBERS) rules[key] = finite(after.rules[key]) ?? rules[key];
  for (const { key } of RULE_SWITCHES) rules[key] = after.rules[key];
  return { rules };
}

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
function settingsPatch(before: Draft, after: Draft, current: FactorySettings): Partial<FactorySettings> {
  const was: Record<string, unknown> = valuesOf(before);
  const now: Record<string, unknown> = valuesOf(after);
  const patch: Record<string, unknown> = {};
  for (const key of Object.keys(now)) {
    if (now[key] !== undefined && differs(now[key], was[key])) patch[key] = now[key];
  }
  return { ...(patch as Partial<FactorySettings>), ...resourcesPatch(before, after, current), ...rulesPatch(before, after, current), ...foldersPatch(before, after, current) };
}

/** A form with the settings it was made from (`saved`) and what the user made of them (`draft`). */
interface Form {
  saved: Draft;
  draft: Draft;
}

/** The folder blocks the user changed since the form was made. */
function touchedFolders(form: Form): Map<string, FolderDraft> {
  const saved = new Map(Object.entries(form.saved.folders));
  return new Map(Object.entries(form.draft.folders).filter(([folder, block]) => differs(block, saved.get(folder))));
}

/** The fields of the draft that hold a value for each of several parts (the stages, the fields of a folder), each part kept on its own. */
const PARTED = ['models', 'providers', 'providerModels', 'rules'] satisfies (keyof Draft)[];
const isParted = (key: keyof Draft): key is 'models' | 'providers' | 'providerModels' | 'rules' => PARTED.some((part) => part === key);
const isDraftKey = (draft: Draft, key: string): key is keyof Draft => key in draft;

/**
 * `fresh` with the parts the user changed in `edited` (against `was`): a part that nobody else touched since follows the stored
 * value, so a change made elsewhere is not written back over. A part the user took away stays away.
 */
function withTouchedParts<T extends object>(was: T | undefined, edited: T, fresh: T): T {
  if (!differs(was, fresh)) return edited;
  const before = new Map<string, unknown>(Object.entries(was ?? {}));
  const after = new Map<string, unknown>(Object.entries(edited));
  const stored = new Map<string, unknown>(Object.entries(fresh));
  const kept: T = { ...fresh };
  for (const part of new Set([...stored.keys(), ...before.keys(), ...after.keys()])) {
    const value = differs(after.get(part), before.get(part)) ? after.get(part) : stored.get(part);
    if (value === undefined) Reflect.deleteProperty(kept, part);
    else Object.assign(kept, { [part]: value });
  }
  return kept;
}

/**
 * The form once the settings it was made from are no longer the stored ones (the engine wrote its own fields, a save came
 * from elsewhere): what the user did not touch follows the stored settings, what they edited stays as typed, down to the part
 * of a field that holds one for each stage and to the field of a folder.
 */
function rebase(form: Form, fresh: Draft): Form {
  if (!differs(form.saved, fresh)) return form;
  const draft: Draft = { ...fresh };
  for (const key of Object.keys(fresh).filter((name): name is keyof Draft => isDraftKey(fresh, name))) {
    if (key === 'folders' || !differs(form.draft[key], form.saved[key])) continue;
    Object.assign(draft, { [key]: isParted(key) ? withTouchedParts(form.saved[key], form.draft[key], fresh[key]) : form.draft[key] });
  }
  const touched = touchedFolders(form);
  draft.folders = Object.fromEntries(Object.entries(fresh.folders).map(([folder, block]) => [folder, withTouchedParts(form.saved.folders[folder], touched.get(folder) ?? block, block)]));
  return { saved: fresh, draft };
}

export { CONCURRENCY_WARNING, folderDraftOf, folderBlock, draftOf, FIELD_NAMES, blankFields, settingsPatch, rebase };
export type { FolderDraft, Draft, Form };
