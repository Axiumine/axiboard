// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// stage-build.ts: the parts of the build stage that are about files: the feedback the builder reads, and build.md, which
// keeps the log of every round (the builder resumes its conversation, but a person reads the file).

import type { BuildOutput } from '../../common/factory/outputs';
import { buildFile } from '../../common/factory/stage-files';
import type { FactoryJob } from '../../common/factory/types';
import { numbered } from './stage-run';
import type { StageDeps } from './stage-run';

const FEEDBACK = /^feedback-\d+\.md$/;
const LOG_MARK = '\n## Log\n\n';

/** The latest feedback file of the job, as a list of its name (none when there is none). */
function latestFeedback(names: string[]): string[] {
  return numbered(names, FEEDBACK).slice(-1);
}

/**
 * The feedback the builder must read: the text it was given, written to the next feedback file, or else the latest file
 * the engine wrote.
 */
function feedbackFor(deps: StageDeps, job: FactoryJob, text: string | undefined): string[] {
  const names = deps.files.list(job.projectId, job.id);
  if (text === undefined || text.trim() === '') return latestFeedback(names);
  const next = `feedback-${numbered(names, FEEDBACK).length + 1}.md`;
  deps.files.write(job.projectId, job.id, next, `${text.trim()}\n`);
  return [next];
}

/** The rounds of the Log section of an earlier build.md, without the round that is being written again. */
function earlierLog(old: string | null, round: number): string {
  const at = old === null ? -1 : old.indexOf(LOG_MARK);
  if (old === null || at < 0) return '';
  const log = old.slice(at + LOG_MARK.length);
  const again = log.indexOf(`### Round ${round}\n`);
  return (again < 0 ? log : log.slice(0, again)).trim();
}

/** build.md of this round: the file as stage-files writes it, with the log of the earlier rounds kept before this round's. */
function buildDocument(output: BuildOutput, round: number, old: string | null): string {
  const text = buildFile(output, round);
  const earlier = earlierLog(old, round);
  if (earlier === '') return text;
  const at = text.indexOf(`${LOG_MARK}### Round ${round}\n`) + LOG_MARK.length;
  return `${text.slice(0, at)}${earlier}\n\n${text.slice(at)}`;
}

export { buildDocument, feedbackFor, latestFeedback };
