// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The words of the factory's settings form, field by field, and the limits of its numbers: the Factory tab of the desktop and
// the phone's settings screen show the same labels and the same hints, and the engine fits every number to the same limits
// (src/common/factory/settings.ts). Shared with the phone app (@axiboard/shared): no DOM, no Node.
import type { FactoryPreflight, FolderSettings, FolderView } from './factory-types';

interface FieldText {
  label: string;
  hint?: string;
}

/** The label of each field, and what it is for. A field that has no hint says all it needs in its label. */
const FIELD_TEXT = {
  defaultFolder: { label: 'Default folder', hint: 'Where a job works when its source names no folder. Automatic is the project folder when it is a repository, else the first one.' },
  issueLabel: { label: 'Issue label', hint: 'The label that puts a GitHub issue in the factory.' },
  trustedBots: { label: 'Trusted bots', hint: 'Logins, separated by commas, whose label starts an issue by itself. A bot that labeled an issue can be trusted from the list of issues.' },
  concurrency: { label: 'Concurrency' },
  maxConcurrency: { label: 'Highest concurrency', hint: 'The most the Concurrency field accepts (1-32).' },
  machineRoom: {
    label: 'Machine room',
    hint: 'A new stage starts beside running ones only while the load per CPU is under the first number (0.1-4) and the free memory is over the second (0-1048576 MB). A blank field keeps the value it has.',
  },
  maxRounds: { label: 'Max rounds', hint: 'Rounds of build and review for a job (1-5).' },
  dailyJobs: { label: 'Daily jobs', hint: 'Jobs the factory starts in a day (1-50).' },
  quotaPausePercent: { label: 'Quota pause', hint: 'Pause when the 5-hour window is this full (percent, 10-100).' },
  runWithoutQuota: { label: 'Quota unreadable' },
  gantt: { label: 'Gantt view', hint: 'A timeline of the stages of each job, beside the board.' },
  hours: { label: 'Hours', hint: 'The hours the autopilot may start work, local time. Whole hours, 0-23: anything else is read as any time.' },
  models: { label: 'Models', hint: 'Who runs each phase, and on which model, with what the phase is for.' },
  budgets: {
    label: 'Budgets',
    hint: 'The most a run of a stage may cost, in dollars (more than 0; up to 20 for a judge and 100 for a build), where the provider reports a cost. Codex has no dollar cap per run: it reports no cost, so its runs show as not measured, and only its time limit holds a run.',
  },
  checkCommand: { label: 'Check command' },
  setupCommand: { label: 'Setup command', hint: 'Run once in a new worktree, before anything else (npm ci).' },
  screenshotCommand: { label: 'Screenshot command', hint: 'Run in the worktree before the UX and UI review: it starts the app and saves PNG, JPEG or WebP files in the folder AXIBOARD_SHOTS_DIR names. Blank: the reviewers read the code alone.' },
  baseBranch: { label: 'Base branch' },
  commitStyle: { label: 'Commit style' },
  protectedPaths: { label: 'Protected paths' },
  worktreeGraph: {
    label: 'Code graph',
    hint: 'Gives the stages of each job that run on Claude Code a graph of the code in their worktree, which they search instead of reading files at random. Stages on another provider do not use it: they read the files.',
  },
  review: {
    label: 'Review',
    hint: 'The reviewers get a list of every changed file and then the diff. A lock file left out of it cannot push code past the part they read; a change to one still goes to you. A job that removes test files can ask you even when its approver agrees. At L3 neither waits for you: the notice of the merge says it.',
  },
} as const satisfies Record<string, FieldText>;

/** The text beside a checkbox or a switch of the form. */
const SWITCH_TEXT = {
  runWithoutQuota: 'Run when the quota cannot be read',
  gantt: 'Offer the Gantt view',
  anyHours: 'Any time',
  worktreeGraph: "Code graph of each job's worktree (uses disk space)",
  leaveLockFilesOut: 'Leave lock files out of the review diff',
  askOnTestRemoval: 'Ask me when tests are removed',
} as const;

/** The two commit styles of a folder, as the form offers them. */
const COMMIT_STYLE_OPTIONS: readonly { value: FolderSettings['commitStyle']; label: string }[] = [
  { value: 'conventional', label: 'Conventional (type(scope): subject)' },
  { value: 'free', label: 'Free' },
];

/** The limits of each number of the form: the engine fits a number to them, and a box shows them as its range. */
interface Limits {
  min: number;
  max: number;
  step: number;
}

const FIELD_LIMITS = {
  concurrency: { min: 1, max: 32, step: 1 },
  maxConcurrency: { min: 1, max: 32, step: 1 },
  maxLoadPerCpu: { min: 0.1, max: 4, step: 0.1 },
  minFreeMemoryMb: { min: 0, max: 1_048_576, step: 256 },
  maxRounds: { min: 1, max: 5, step: 1 },
  dailyJobs: { min: 1, max: 50, step: 1 },
  quotaPausePercent: { min: 10, max: 100, step: 1 },
  hour: { min: 0, max: 23, step: 1 },
  judgeUsd: { min: 0, max: 20, step: 1 },
  buildUsd: { min: 0, max: 100, step: 1 },
} as const satisfies Record<string, Limits>;

/** The limits of a box as its title says them: the range, and whole numbers when its step is one. */
const limitsText = (min: number, max: number, step: number): string => `${min} to ${max}${Number.isInteger(step) ? ', whole numbers' : ''}`;

/** What the box of the concurrency says: the jobs that run at once, up to the ceiling the user set. */
const concurrencyHint = (ceiling: number): string => `Jobs that run at once (1-${ceiling}).`;

/** The warning under a concurrency above the one most computers and plans carry. */
const CONCURRENCY_WARNING_TEXT = 'More jobs at once use more of your quota and of this computer';

/** The folder the factory picks by itself, named in the first option of the default folder's list. */
const automaticText = (automatic: string | null): string => (automatic === null ? 'Automatic' : `Automatic: ${automatic}`);

const FOUND = 'found in the repository';
const CHECK_RULE = "Tests, lint, typecheck, build. Run in the job's worktree: exit 0 passes.";

/** What a folder's form holds of the two fields the factory can find by itself. */
interface FolderFields {
  baseBranch: string;
  checkCommand: string;
}

/** The base branch the factory found, when the field is empty and the branch is not one the user set; else ''. */
const foundBase = (draft: FolderFields, view: FolderView | undefined): string => (draft.baseBranch === '' && view?.baseAuto ? view.baseBranch : '');

/** The check command the factory found, under the same condition. */
const foundCheck = (draft: FolderFields, view: FolderView | undefined): string => (draft.checkCommand === '' && view?.checkAuto ? view.checkCommand : '');

/** What an empty base branch means: the branch the factory found, or the plain rule. */
function baseHint(draft: FolderFields, view: FolderView | undefined): string {
  const found = foundBase(draft, view);
  return found === '' ? 'The branch jobs start from and their pull requests go to. Empty means automatic.' : `Automatic: ${found}, ${FOUND}. Type a branch to override it.`;
}

/** What an empty check command means: the command the factory found, that it found none, or the plain rule. */
function checkHint(draft: FolderFields, view: FolderView | undefined): string {
  if (draft.checkCommand !== '' || !view?.checkAuto) return `${CHECK_RULE} Empty means automatic.`;
  return view.checkCommand === '' ? `${CHECK_RULE} No command was ${FOUND}: set one to run checks.` : `${CHECK_RULE} Automatic: ${view.checkCommand}, ${FOUND}.`;
}

/** The built-in protected paths the engine says, none until it does (or when it says none). */
const builtInOf = (view: FolderView | undefined): readonly string[] => view?.builtInPaths ?? [];

/** What the box of protected paths holds: the user's own lines when the built-in ones are listed apart, else the whole list. */
const protectedHint = (builtIn: readonly string[]): string => (builtIn.length > 0
  ? 'Your own paths, one per line. The built-in ones, listed below, always apply too. A job may not change any of them.'
  : 'One per line. Added to the built-in list, which always applies. A job may not change them.');

/** The title of the folded list of built-in protected paths. */
const builtInTitle = (count: number): string => `Built-in paths, always on (${count})`;

type PreflightItem = FactoryPreflight['items'][number];

/** How a finding of the check of a folder is marked: passed, a note that stops nothing, or failed. */
function preflightKind(item: PreflightItem): 'ok' | 'note' | 'failed' {
  if (item.ok) return 'ok';
  return item.blocking === false ? 'note' : 'failed';
}

/** What a folder with no GitHub remote means for its jobs. */
const NO_REMOTE_TEXT = 'No GitHub remote: jobs end at a ready branch.';

/** How far jobs may go in a folder, from the check of it. */
function preflightLevelText(maxLevel: FactoryPreflight['maxLevel'], levelLabel: (level: NonNullable<FactoryPreflight['maxLevel']>) => string): string {
  return maxLevel === null ? 'No job can run here yet.' : `Highest level: ${levelLabel(maxLevel)}`;
}

/** What a save did with the fields that were blank: nothing, and it says which. */
function blankNote(names: readonly string[]): string {
  const one = names.length === 1;
  return `Left as ${one ? 'it was' : 'they were'}, because ${one ? 'it was' : 'they were'} blank: ${names.join(', ')}.`;
}

/** The words of the form that are not a field's label: the placeholders of the machine room, the budgets and the hours. */
const FORM_TEXT = {
  checkFolder: 'Check this folder',
  maxLoad: { label: 'Highest load per CPU', placeholder: 'Load / CPU' },
  minMemory: { label: 'Lowest free memory in MB', placeholder: 'Free MB' },
  judge: { name: 'Judge', label: 'Judge budget', title: 'More than 0, up to 20 dollars' },
  build: { name: 'Build', label: 'Build budget', title: 'More than 0, up to 100 dollars' },
  hours: { from: 'From hour', to: 'To hour', between: 'to' },
} as const;

export {
  CHECK_RULE, FORM_TEXT, COMMIT_STYLE_OPTIONS, CONCURRENCY_WARNING_TEXT, FIELD_LIMITS, FIELD_TEXT, FOUND, NO_REMOTE_TEXT, SWITCH_TEXT, automaticText, baseHint, blankNote, builtInOf, builtInTitle,
  checkHint, concurrencyHint, foundBase, foundCheck, limitsText, preflightKind, preflightLevelText, protectedHint,
};
export type { FieldText, FolderFields, Limits, PreflightItem };
