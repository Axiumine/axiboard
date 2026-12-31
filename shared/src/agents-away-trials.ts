// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The words and small rules of an agent's Trials tab, the same on the computer and on a paired device: what is asked
// before a run or a calibration, the kinds of check of a case and what a new one holds.

import type { CalibrationRow, TrialCase, TrialCaseDraft, TrialExpectation, TrialPlan, TrialState } from './agent-trials';
import { TRIAL_MINUTES_DEFAULT } from './agent-trials';
import type { AgentCli } from './agent-profile';

type CliNames = Readonly<Record<AgentCli, string>>;
type CheckKind = TrialExpectation['kind'];

const CHECK_KINDS: readonly { value: CheckKind; label: string }[] = [
  { value: 'command', label: 'A command passes' },
  { value: 'present', label: 'A text is there' },
  { value: 'absent', label: 'A text is not there' },
  { value: 'review', label: 'A reviewer agrees' },
];

const RUN_STATES: Readonly<Record<TrialState, string>> = { running: 'Running', done: 'Done', cancelled: 'Stopped', failed: 'Did not finish' };

const TRIAL_WORDS = {
  cases: 'Cases',
  noCases: 'A case is a request, the commit it starts from and what must be true at the end. A few real ones are enough.',
  name: 'Name',
  request: 'Request',
  requestPlaceholder: 'What the session is asked to do.',
  project: 'Project',
  pickProject: 'Pick a project',
  repository: 'Repository',
  commit: 'Starts from the commit',
  atTheEnd: 'At the end',
  whatIsChecked: 'What is checked',
  command: 'Command',
  commandPlaceholder: 'The command, with its install step: it runs in a fresh copy',
  atMost: 'At most',
  minutes: 'minutes',
  text: 'Text',
  textPlaceholder: 'The text',
  file: 'File',
  filePlaceholder: 'In this file (empty: in the changes and the answer)',
  criteria: 'What the reviewer judges',
  judgedBy: 'Judged by',
  ownCli: 'The agent’s own CLI, without its instructions',
  addCheck: 'Add another check',
  commandsNote: 'Axiboard runs the commands you save here, in a copy of the repository that is removed after.',
  saveCase: 'Save case',
  discardWritten: 'Discard what you wrote of this case?',
  discardOther: 'Discard the case you are writing?',
  compare: 'Compare two versions',
  againstProposal: 'today’s instructions and the proposal',
  againstPrevious: 'today’s instructions and the ones before',
  othersRun: 'Another agent’s trials are running.',
  calibrate: 'Calibrate as a reviewer',
  calibrateMeta: 'planted errors and clean diffs',
  noFinding: 'No finding.',
  noAgentForTrial: 'Create an agent first: a trial is a case of an agent.',
  saveAs: 'Save as a trial for…',
  saveAsHead: 'Save as a trial for',
};

const BLANK_CASE: TrialCaseDraft = { name: '', request: '', projectId: '', folder: '', commit: 'HEAD', expectations: [{ kind: 'command', command: '', minutes: TRIAL_MINUTES_DEFAULT }] };

function blankExpectation(kind: CheckKind): TrialExpectation {
  if (kind === 'command') return { kind, command: '', minutes: TRIAL_MINUTES_DEFAULT };
  if (kind === 'review') return { kind, criteria: '', reviewerId: '' };
  return { kind, text: '', file: '' };
}

const checkKindOf = (value: string): CheckKind => CHECK_KINDS.find((kind) => kind.value === value)?.value ?? 'command';

function caseSummary({ commit, expectations }: Pick<TrialCase, 'commit' | 'expectations'>): string {
  const checks = expectations.length === 1 ? '1 check' : `${expectations.length} checks`;
  return `from ${commit.slice(0, 8)} · ${checks}`;
}

/** The words of the question before a run. */
function planText(cli: AgentCli, plan: TrialPlan, names: CliNames): string {
  const judges = plan.judges.map((judge) => names[judge]).join(' and ');
  const questions = plan.questions ? ` and ${plan.questions} questions with no tool (to ${judges})` : '';
  const commands = plan.commands.length ? `\n\nAxiboard will run, in a copy of the repository:\n${plan.commands.join('\n')}` : '';
  return `Run the trials?\n\n${plan.sessions} coding sessions${questions} on ${names[cli]} (${plan.model || 'default model'}), one after the other: ${plan.labels[0]} and ${plan.labels[1]}. They use your quota. The sessions edit files and run no command of their own.${commands}`;
}

/** The words of the question before a calibration. */
function calibrationText(name: string, cliName: string, plan: { model: string; questions: number }): string {
  return `Calibrate “${name}”?\n\n${plan.questions} questions with no tool on ${cliName} (${plan.model || 'default model'}): recent diffs of the repository, with and without a planted error. Secrets of a known shape are masked. They use your quota.`;
}

function calibrationOutcome({ planted, found, verdict }: CalibrationRow): string {
  if (planted) return `${planted.what}: ${found ? 'found' : 'missed'}`;
  return `clean: ${verdict === 'issues' ? 'false alarm' : verdict}`;
}

export type { CheckKind };
export { CHECK_KINDS, RUN_STATES, TRIAL_WORDS, BLANK_CASE, blankExpectation, checkKindOf, caseSummary, planText, calibrationText, calibrationOutcome };
