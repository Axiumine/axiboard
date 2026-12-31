// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The diffs of a calibration: recent commits of a repository that are small enough to review and have a place for an
// error, each asked about twice, as it is and with the error put in (mutate.ts).

import { CALIBRATION_DIFFS } from '../../../../shared/src/agent-trials';
import { isSecretPath } from '../../../common/factory/escalation';
import { maskSecrets } from '../ask-prompt';
import { plant, type Planted } from './mutate';
import type { Git } from './worktree';

export interface Sample {
  commit: string;
  subject: string;
  diff: string;
  planted: Planted;
}

const LOOKED_AT = 60;
const MOST_LINES = 300;

interface Candidate {
  commit: string;
  subject: string;
}

async function sampleOf(git: Git, folder: string, { commit, subject }: Candidate, seed: number): Promise<Sample | null> {
  const named = await git(['show', '--format=', '--no-renames', '--name-only', '-z', commit], folder);
  // A file that may hold secrets goes to no provider, and what looks like one in the others is masked.
  const paths = named.split('\0').filter((name) => name.trim() && !isSecretPath(name.trim()));
  if (!paths.length) return null;
  const shown = await git(['-c', 'core.quotePath=false', 'show', '--format=', '--no-ext-diff', '--no-textconv', '--no-color', '--unified=8', commit, '--', ...paths.map((name) => `:(top,literal)${name.trim()}`)], folder);
  const diff = maskSecrets(shown).text;
  if (diff.split('\n').length > MOST_LINES) return null;
  const planted = plant(diff, seed);
  return planted && { commit, subject, diff, planted };
}

/** The latest ones that fit, five at most. */
export async function samplesOf(git: Git, folder: string): Promise<Sample[]> {
  const log = await git(['log', '--no-merges', `-n${LOOKED_AT}`, '--format=%H%x09%s'], folder);
  const found: Sample[] = [];
  for (const line of log.split('\n')) {
    const [commit, ...words] = line.split('\t');
    const sample = await sampleOf(git, folder, { commit: String(commit), subject: words.join('\t') }, found.length);
    if (sample) found.push(sample);
    if (found.length === CALIBRATION_DIFFS) break;
  }
  if (!found.length) throw new Error('No recent commit of this repository is small enough and has a place for an error.');
  return found;
}
