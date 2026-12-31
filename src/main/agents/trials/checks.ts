// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Whether what a case expects is true in the worktree of its session.

import { readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import type { TrialCheck, TrialExpectation } from '../../../../shared/src/agent-trials';
import { isInside } from '../../real-path';

export interface Ran {
  code: number;
  output: string;
  timedOut: boolean;
}

export interface Verdict {
  pass: boolean;
  reason: string;
}

export interface CheckPlace {
  worktree: string;
  /** What the session changed, and what it said. */
  diff: string;
  answer: string;
  /** Runs a command the user wrote in the case, in the worktree. */
  run(command: string, minutes: number): Promise<Ran>;
  judge(criteria: string, reviewerId: string): Promise<Verdict>;
}

const TAIL = 600;

/** The lines the diff adds, without their marks. */
export const addedLines = (diff: string): string =>
  diff
    .split('\n')
    .filter((line) => line.startsWith('+') && !line.startsWith('+++ '))
    .map((line) => line.slice(1))
    .join('\n');

/** The text of a file of the worktree; null for one that is not there, or that leaves it through a link. */
async function fileText(worktree: string, file: string): Promise<string | null> {
  try {
    const [root, target] = await Promise.all([realpath(worktree), realpath(path.join(worktree, file))]);
    return isInside(target, root) ? await readFile(target, 'utf8') : null;
  } catch {
    return null;
  }
}

async function command({ command: text, minutes }: Extract<TrialExpectation, { kind: 'command' }>, place: CheckPlace): Promise<TrialCheck> {
  const { code, output, timedOut } = await place.run(text, minutes);
  // The shell did not find the command, or could not run it: that says nothing of the work.
  if (!timedOut && (code === 126 || code === 127)) throw new Error(`“${text}” cannot run in the worktree of a trial (exit code ${code}): ${output.slice(-TAIL)}`);
  const why = timedOut ? `Stopped after ${minutes} minutes.` : `Exit code ${code}.`;
  return { text: `${text} passes`, pass: code === 0 && !timedOut, detail: `${why}\n${output.slice(-TAIL)}`.trim() };
}

async function textCheck({ kind, text, file }: Extract<TrialExpectation, { kind: 'present' | 'absent' }>, place: CheckPlace): Promise<TrialCheck> {
  const where = file || 'the changes and the answer';
  const searched = file ? await fileText(place.worktree, file) : `${addedLines(place.diff)}\n${place.answer}`;
  const said = `“${text}” is ${kind === 'present' ? 'in' : 'not in'} ${where}`;
  // A text is not gone from a file because the file is: the case asked for the file without it.
  if (searched === null && kind === 'absent') return { text: said, pass: false, detail: 'File gone.' };
  const has = searched?.includes(text) ?? false;
  return { text: said, pass: has === (kind === 'present'), detail: has ? 'Found.' : 'Not found.' };
}

export async function checkExpectation(expected: TrialExpectation, place: CheckPlace): Promise<TrialCheck> {
  if (expected.kind === 'command') return command(expected, place);
  if (expected.kind !== 'review') return textCheck(expected, place);
  const { pass, reason } = await place.judge(expected.criteria, expected.reviewerId);
  return { text: `A reviewer agrees: ${expected.criteria}`, pass, detail: reason };
}
