// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the factory tells the user through the notification centre (which reaches the paired phones too): where a job needs
// a person, the pull requests it merged by itself, and the day merging alone is turned on. The words are plain and name no
// path of this computer.
import { isTestFile } from '../../common/factory/test-files';
import type { FactoryJob, FactoryStage } from '../../common/factory/types';
import { publicText } from './engine-text';
import type { EngineDeps, Notice } from './engine-types';

/** What a person is told about a merge the engine made alone. */
interface MergedAlone {
  /** The merge commit on the base branch, when GitHub said which. */
  commit: string | null;
  /** How many files of tests the change touched, or null when git could not say. */
  tests: number | null;
  /** The stage of a job that no longer waited for its commit when the merge queue landed it. */
  despite?: FactoryStage;
}

/** The file of a job that says what its approved change touches that is worth a person's eyes, one reason a line. */
const delicateFile = (job: Pick<FactoryJob, 'round'>): string => `round-${job.round}/delicate.md`;

/** What a person may want to look at after a merge nobody was asked about: the content of `delicateFile`, or null. */
function delicateLine(delicate: string | null): string[] {
  const reasons = publicText(delicate ?? '').split('\n').map((reason) => reason.trim().replace(/\.$/, '')).filter(Boolean);
  return reasons.length === 0 ? [] : [`Worth a look: ${reasons.join('; ')}.`];
}

/** How many of the changed paths are tests. */
function testsAmong(paths: readonly string[]): number {
  return new Set(paths.filter(isTestFile)).size;
}

/** What the notice says about the tests of a merge: none changed, how many did, or that git could not tell. */
function testsLine(tests: number | null): string {
  if (tests === null) return 'Whether a test changed with it could not be read.';
  if (tests === 0) return 'No test changed with it.';
  return tests === 1 ? 'One test file changed with it.' : `${tests} test files changed with it.`;
}

/** How to undo the merge in one line: `git revert -m 1` of the merge commit, by its short hash when it is known. */
function undoLine(commit: string | null): string {
  return commit === null
    ? 'To undo it, run git revert -m 1 on the merge commit of the pull request.'
    : `To undo it, run git revert -m 1 ${commit.slice(0, 7)}.`;
}

/** What the notice says first: a merge made alone, or a commit that landed although its job had left the merge. */
function mergedHead(job: FactoryJob, despite: FactoryStage | undefined): string {
  const number = job.pr === undefined ? '' : ` Pull request #${job.pr.number}.`;
  if (despite === undefined) return `Merged by itself into ${job.baseBranch}: ${job.item.title}.${number} Nobody read it before it was merged.`;
  const left = despite === 'stopped' || despite === 'rejected' ? `was ${despite}` : 'had left the merge';
  return `Landed on ${job.baseBranch} although the job ${left}: ${job.item.title}.${number} The merge queue did not let its commit go in time.`;
}

/** What the factory went on with when nobody answered a question of the job: said again now that it is merged. */
function assumedLine(job: FactoryJob): string[] {
  const assumed = publicText(job.recovery?.assumed?.text ?? '').replaceAll('\n', '; ');
  if (assumed === '') return [];
  return [`Nobody answered its question, so it went on with: ${assumed}${assumed.endsWith('.') ? '' : '.'}`];
}

/** The notice of a pull request the factory merged by itself, at the level where nobody reads a change before it is merged. */
function mergedAloneText(job: FactoryJob, facts: MergedAlone, delicate: string | null): string {
  return [
    mergedHead(job, facts.despite),
    ...delicateLine(delicate),
    ...assumedLine(job),
    testsLine(facts.tests),
    undoLine(facts.commit),
  ].join(' ');
}

/** The notice of turning merging alone on: who did not do it learns of it, and where to lower it. */
const MERGE_ALONE_ON =
  'Merging alone is on: the factory now merges the pull requests its approver approves, and nobody reads them first. To lower it, choose another level of autonomy in the Factory tab, on the computer or on a phone.';

/** Tells the user that the project's level of autonomy went up to merging alone. */
function mergeAloneIsOn(deps: Pick<EngineDeps, 'notifyProject'>, projectId: string): void {
  deps.notifyProject(projectId, MERGE_ALONE_ON);
}

/** The notice of a job that is ready: a held back merge adds its note, which says what to do. */
function readyText(job: FactoryJob): string {
  const head = `${job.pr === undefined ? 'Branch ready' : 'Pull request ready'}: ${job.item.title}`;
  return job.question === undefined ? head : `${head}. ${job.question}`;
}

/** Whether the job came to a person from the merge step: only then is there a merge for the person to make. A conflict at build time is a plain decision. */
function failedMerging(job: FactoryJob): boolean {
  return job.humanReason === 'merge' && job.stages?.at(-2)?.stage === 'merging';
}

/** The notice of a stage a person has to act on, and of a job that ended. A merge that was held back or failed says what to do. */
const NOTICES: Partial<Record<FactoryStage, (job: FactoryJob) => [Notice, string]>> = {
  'needs-info': (job) => ['needs-info', `Needs your answer: ${String(job.question)}`],
  'needs-human': (job) =>
    failedMerging(job)
      ? ['needs-human', `The merge needs you: ${job.item.title}. ${String(job.question)} Merge it yourself, or open the job and send it back.`]
      : ['needs-human', `Needs your decision: ${String(job.question)}`],
  'pr-ready': (job) => ['pr-ready', readyText(job)],
  merged: (job) => ['merged', `Merged: ${job.item.title}`],
  rejected: (job) => ['rejected', `Rejected: ${job.item.title}`],
};

export { NOTICES, delicateFile, mergeAloneIsOn, mergedAloneText, testsAmong };
export type { MergedAlone };
