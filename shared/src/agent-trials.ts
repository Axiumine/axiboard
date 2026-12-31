// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The trials of an agent: a few cases (a request, a repository and the commit it starts from, what must be true at the
// end), a run that does them with two versions of the instructions, and the calibration of a reviewer. What a window
// sends is read here. Plain data: nothing here reads or writes anything.

import type { AgentCli } from './agent-profile';
import { isList, isRecord } from './is-record';

/** The most cases one agent has, expectations one case has, and characters of a request. */
const TRIAL_CASES_MAX = 5;
const TRIAL_EXPECTATIONS_MAX = 5;
const TRIAL_REQUEST_MAX = 8000;
const TRIAL_TEXT_MAX = 2000;
const TRIAL_NAME_MAX = 80;
const TRIAL_MINUTES_DEFAULT = 5;
const TRIAL_MINUTES_MAX = 20;
/** How many diffs a calibration plants an error in; as many are asked about as they are. */
const CALIBRATION_DIFFS = 5;

type TrialExpectation =
  | { kind: 'command'; command: string; minutes: number }
  /** `file` is a path in the repository; '' looks at what the session changed and answered. */
  | { kind: 'present' | 'absent'; text: string; file: string }
  /** `reviewerId` is an agent that judges; '' asks the CLI of the agent on trial. */
  | { kind: 'review'; criteria: string; reviewerId: string };

interface TrialCaseDraft {
  id?: string;
  name: string;
  request: string;
  projectId: string;
  /** A folder of the project that is a git repository. */
  folder: string;
  commit: string;
  expectations: TrialExpectation[];
}

type TrialCase = Required<TrialCaseDraft> & { profileId: string; createdAt: string };

/** A change of an agent's instructions that waits for the user. */
interface InstructionProposal {
  profileId: string;
  instructions: string;
  by: 'user' | 'session';
  sourceSessionId: string | null;
  at: string;
}

type TrialState = 'running' | 'done' | 'cancelled' | 'failed';

/** `before` is the version the other one is compared with. */
type TrialVersion = 'before' | 'after';

interface TrialCheck {
  text: string;
  pass: boolean;
  detail: string;
}

interface TrialResult {
  caseId: string;
  caseName: string;
  version: TrialVersion;
  pass: boolean;
  checks: TrialCheck[];
}

interface TrialRun {
  id: string;
  profileId: string;
  state: TrialState;
  /** The version before the last save, or the proposal that waits. */
  against: 'previous' | 'proposal';
  /** The version of the instructions when it started, and the proposal it tried ('' for none). */
  revision: number;
  proposalAt: string;
  /** What the two versions are called, the one compared with first. */
  labels: [string, string];
  cases: number;
  done: number;
  total: number;
  error: string;
  startedAt: string;
  decided: '' | 'adopted' | 'discarded';
  results: TrialResult[];
}

interface CalibrationRow {
  commit: string;
  subject: string;
  /** Where the error was put and what it is; null for a diff left as it was. */
  planted: { file: string; line: number; what: string } | null;
  verdict: 'pass' | 'issues' | 'cannot check';
  /** The reviewer named the planted line. */
  found: boolean;
  note: string;
}

interface CalibrationRun {
  id: string;
  profileId: string;
  state: TrialState;
  projectId: string;
  folder: string;
  done: number;
  total: number;
  error: string;
  startedAt: string;
  rows: CalibrationRow[];
}

/** What a run costs, said before it starts. */
interface TrialPlan {
  cli: AgentCli;
  model: string;
  /** Coding sessions that will run, and questions with no tool besides them. */
  sessions: number;
  questions: number;
  /** The CLIs those questions go to. */
  judges: AgentCli[];
  /** The commands Axiboard will run itself. */
  commands: string[];
  labels: [string, string];
}

/** The work of one version of the instructions. Counts, not a mark. */
interface VersionResults {
  revision: number;
  sessions: number;
  files: number;
  merged: number;
  closed: number;
  /** In dollars by the price list; null when nothing of it has a price. */
  cost: number | null;
  /** Some answers have no known price: the cost is at least this. */
  unpriced: boolean;
}

interface TrialOverview {
  cases: TrialCase[];
  proposal: InstructionProposal | null;
  run: TrialRun | null;
  calibration: CalibrationRun | null;
  /** The agent whose run or calibration is going on, if any: one at a time. */
  busyWith: string | null;
}

const fields = (value: unknown): Record<string, unknown> => (isRecord(value) ? value : {});

function textIn(value: unknown, what: string, most: number): string {
  if (typeof value !== 'string' || value.includes('\u0000')) throw new Error(`${what} is not a text.`);
  if (value.length > most) throw new Error(`${what} is longer than ${most} characters.`);
  return value.trim();
}

function filled(value: unknown, what: string, most: number): string {
  const text = textIn(value, what, most);
  if (!text) throw new Error(`${what} is empty.`);
  return text;
}

function minutesOf(value: unknown): number {
  const minutes = value === undefined ? TRIAL_MINUTES_DEFAULT : value;
  if (typeof minutes !== 'number' || !Number.isInteger(minutes) || minutes < 1 || minutes > TRIAL_MINUTES_MAX) throw new Error(`A command may take from 1 to ${TRIAL_MINUTES_MAX} minutes.`);
  return minutes;
}

/** A path inside the repository: no root, no way up. */
function fileOf(value: unknown): string {
  const file = textIn(value ?? '', 'The file', TRIAL_TEXT_MAX);
  const leaves = file.startsWith('/') || file.startsWith('\\') || /^[A-Za-z]:/.test(file) || file.split(/[/\\]/).includes('..');
  if (leaves) throw new Error('The file is a path inside the repository.');
  return file;
}

function expectationOf(value: unknown): TrialExpectation {
  const { kind, command, minutes, text, file, criteria, reviewerId } = fields(value);
  if (kind === 'command') return { kind, command: filled(command, 'The command', TRIAL_TEXT_MAX), minutes: minutesOf(minutes) };
  if (kind === 'present' || kind === 'absent') return { kind, text: filled(text, 'The text to look for', TRIAL_TEXT_MAX), file: fileOf(file) };
  if (kind === 'review') return { kind, criteria: filled(criteria, 'What the reviewer judges', TRIAL_TEXT_MAX), reviewerId: textIn(reviewerId ?? '', 'The reviewer', 200) };
  throw new Error('This is not a kind of expectation.');
}

function expectationsOf(value: unknown): TrialExpectation[] {
  const list = isList(value) ? value : [];
  if (!list.length) throw new Error('Say at least one thing that must be true at the end.');
  if (list.length > TRIAL_EXPECTATIONS_MAX) throw new Error(`A case has at most ${TRIAL_EXPECTATIONS_MAX} things that must be true.`);
  return list.map(expectationOf);
}

function commitOf(value: unknown): string {
  const commit = filled(value, 'The commit', 200);
  if (commit.startsWith('-') || /\s/.test(commit)) throw new Error('This is not a commit.');
  return commit;
}

function readTrialCase(value: unknown): TrialCaseDraft {
  const { id, name, request, projectId, folder, commit, expectations } = fields(value);
  return {
    ...(typeof id === 'string' && id ? { id: textIn(id, 'The case', 200) } : {}),
    name: filled(name, 'The name', TRIAL_NAME_MAX),
    request: filled(request, 'The request', TRIAL_REQUEST_MAX),
    projectId: filled(projectId, 'The project', 200),
    folder: filled(folder, 'The repository', 4096),
    commit: commitOf(commit),
    expectations: expectationsOf(expectations),
  };
}

/** How many cases of one version passed. */
function passedOf(results: readonly TrialResult[], version: TrialVersion): number {
  return results.filter((result) => result.version === version && result.pass).length;
}

/** "from 3/5 to 4/5". */
function trialScore({ results, cases }: Pick<TrialRun, 'results' | 'cases'>): string {
  return `from ${passedOf(results, 'before')}/${cases} to ${passedOf(results, 'after')}/${cases}`;
}

/** What a calibration found: planted errors named, and clean diffs said to have some. */
function calibrationScore(rows: readonly CalibrationRow[]): { found: number; planted: number; alarms: number; clean: number; unread: number } {
  const planted = rows.filter((row) => row.planted);
  const clean = rows.filter((row) => !row.planted);
  return {
    found: planted.filter((row) => row.found).length,
    planted: planted.length,
    alarms: clean.filter((row) => row.verdict === 'issues').length,
    clean: clean.length,
    unread: rows.filter((row) => row.verdict === 'cannot check').length,
  };
}

export type { TrialExpectation, TrialCaseDraft, TrialCase, InstructionProposal, TrialState, TrialVersion, TrialCheck, TrialResult, TrialRun, CalibrationRow, CalibrationRun, TrialPlan, VersionResults, TrialOverview };
export { TRIAL_CASES_MAX, TRIAL_EXPECTATIONS_MAX, TRIAL_REQUEST_MAX, TRIAL_TEXT_MAX, TRIAL_NAME_MAX, TRIAL_MINUTES_DEFAULT, TRIAL_MINUTES_MAX, CALIBRATION_DIFFS, readTrialCase, passedOf, trialScore, calibrationScore };
