// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The words of the checks without a model (the branch, the red proof, who changed a file, the conflicts) and of the
// agents that worked on the same files, the same on the computer and on a paired device.
//
// Shared with the phone app: no DOM, no Node.

import type { BranchReport, FileConflict, FileSession, RedProofResult } from './remote/dto-agents-checks';

/** How many things there are to look at. */
const findingsCount = ({ risks, weakened }: Pick<BranchReport, 'risks' | 'weakened'>): number => risks.length + weakened.length;

/** The message for the session about the tests that got weaker; '' when none did. */
function findingsText({ weakened, removedTests }: Pick<BranchReport, 'weakened' | 'removedTests'>): string {
  const lines = [...weakened.map(({ file, what }) => `In ${file} you ${what}: restore them or explain.`), ...removedTests.map((file) => `You deleted the test file ${file}: restore it or explain.`)];
  return lines.join('\n');
}

function branchTitle(count: number): string {
  if (!count) return 'Tests changed';
  return count === 1 ? '1 thing to look at' : `${count} things to look at`;
}

/** How many files of a risk are named; the others are counted. */
const BRANCH_FILES_SHOWN = 8;

const branchBaseText = ({ ref, commit }: BranchReport['base']): string => `Compared with ${ref} (${commit}), uncommitted changes too.`;
const branchComparedText = (base: BranchReport['base']): string => `${branchBaseText(base)} Read with git alone, no model.`;
const BRANCH_PARTIAL = 'The change is too large to read every line of it.';

const RED_PROOF_OUTCOMES: Readonly<Record<RedProofResult['outcome'], string>> = {
  'failed-before': 'Failed before: the test proves something.',
  'passed-before': 'Passed before: the test proves nothing.',
  'cannot-check': 'Cannot check.',
};
const redProofIntro = (base: string): string => `The tests run in a temporary worktree, first with the code of this branch and then with the code of ${base}. It borrows the installed packages of your folder. This command runs on your computer, twice:`;

const WHO_CHANGED = 'Who changed it';
const WHO_CHANGED_NOTE = 'From the activity Axiboard indexed. Changes made by shell commands do not show here.';
const NO_SESSION_CHANGED = 'No indexed session changed this file.';
const whyChangedQuestion = (name: string): string => `Why was ${name} changed this way?`;
/** The file's own name, of a path of the computer. */
const changedFileName = (filePath: string): string => filePath.slice(Math.max(filePath.lastIndexOf('/'), filePath.lastIndexOf('\\')) + 1);
const editsText = ({ edits }: Pick<FileSession, 'edits'>): string => (edits === 1 ? '1 edit' : `${edits} edits`);

const conflictSentence = ({ file, how, by }: FileConflict): string => `${file} also ${how} by ${by}`;

/** How many sessions each agent has on the files of a session. It is how often, not how well. */
type Experience = Readonly<Record<string, number>>;

/** The agents with the most sessions on these files first; the others keep their order. */
// Not toSorted: the phone's engine does not have it.
const experiencedFirst = <A extends { id: string }>(agents: readonly A[], experience: Experience): A[] => [...agents].sort((a, b) => (experience[b.id] ?? 0) - (experience[a.id] ?? 0));

function experienceNote(experience: Experience, id: string): string {
  const count = experience[id] ?? 0;
  if (!count) return '';
  return count === 1 ? '1 session on these files' : `${count} sessions on these files`;
}

export type { Experience };
export { findingsCount, findingsText, branchTitle, BRANCH_FILES_SHOWN, branchBaseText, branchComparedText, BRANCH_PARTIAL, RED_PROOF_OUTCOMES, redProofIntro, WHO_CHANGED, WHO_CHANGED_NOTE, NO_SESSION_CHANGED, whyChangedQuestion, changedFileName, editsText, conflictSentence, experiencedFirst, experienceNote };
