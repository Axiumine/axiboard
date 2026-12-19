// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a job's change is measured from: the diff for the reviewers, the changed files and the commit messages. A job
// stacked on a parent that is still open is measured from the parent's branch; any other job from its base branch. With
// a GitHub remote the ref is the remote's (`origin/<branch>`, fetched before the worktree is made); without one it is the
// local branch.
import { FINAL_STAGES } from './transitions';
import type { FactoryJob } from './types';

type Parent = Pick<FactoryJob, 'stage' | 'branch'>;

/** The parent a job is stacked on, while that job is open (not merged, rejected or stopped); otherwise nothing. */
function openParent<P extends Parent>(parent: P | null | undefined): P | undefined {
  return parent == null || FINAL_STAGES.has(parent.stage) ? undefined : parent;
}

/** The ref the job's change is measured from. `remote` is whether the job's folder has a GitHub remote. */
function baseRefOf(job: Pick<FactoryJob, 'baseBranch'>, parent: Parent | null | undefined, remote: boolean): string {
  const from = openParent(parent)?.branch ?? job.baseBranch;
  return remote ? `origin/${from}` : from;
}

export { baseRefOf, openParent };
