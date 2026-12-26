// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A problem the reviewers find again in the review right after the one that reported it: the builder could not put it
// right, so a person is asked before the rounds run out. A finding has no id and a reviewer words it anew each time, so
// two of them are the same only on the cautious side: the same file, and most of the words of the problem. The findings
// of the last review are kept with the job's files.
import type { ReviewFinding, ReviewOutput } from '../../common/factory/outputs';
import type { FactoryJob, StageOutcome } from '../../common/factory/types';
import { fieldsOf, holdsTexts, isList } from '../../common/unknown-values';
import type { EngineCtx } from './engine-core';

const FILE = 'review-findings.json';
/** The share of the words of the two problems, together, that both have to have. */
const ALIKE = 0.6;
/** Problems of fewer words than this say too little to be told apart: they are the same only word for word. */
const FEW_WORDS = 5;

interface Mark {
  file: string;
  words: string[];
}

const isMark = (one: unknown): one is Mark => holdsTexts(one, ['file']) && isList(fieldsOf(one).words);

/** A finding as it is compared: its file without the line, and the words of its problem, each once. */
function markOf({ where, problem }: ReviewFinding): Mark {
  const [file = ''] = where.trim().toLowerCase().split(':', 1);
  return { file, words: [...new Set(problem.toLowerCase().match(/[\p{L}\p{N}_]{3,}/gu))] };
}

function same(one: Mark, other: Mark): boolean {
  if (one.file === '' || one.file !== other.file) return false;
  const shared = one.words.filter((word) => other.words.includes(word)).length;
  const all = one.words.length + other.words.length - shared;
  if (Math.min(one.words.length, other.words.length) < FEW_WORDS) return all > 0 && shared === all;
  return shared / all >= ALIKE;
}

/** What the review before this one found; nothing when there was none in this build, or its file cannot be read. */
function before(ctx: EngineCtx, job: FactoryJob): Mark[] {
  try {
    const kept: unknown = JSON.parse(ctx.deps.files.read(job.projectId, job.id, FILE) ?? 'null');
    const { round, marks } = fieldsOf(kept);
    // A build that started again from its first round (a new spec) is not compared with the one before it.
    return typeof round === 'number' && round < job.round && isList(marks) ? marks.filter(isMark) : [];
  } catch {
    return [];
  }
}

/** The outcome of a review, saying which problem came back when one did; what this review found is kept for the next. */
function withRepeats(ctx: EngineCtx, job: FactoryJob, outcome: StageOutcome, outputs: Partial<Record<string, ReviewOutput>>): StageOutcome {
  if (outcome.stage !== 'review') return outcome;
  const found = Object.values(outputs).flatMap((review) => (review?.verdict === 'CHANGES' && isList(review.findings) ? review.findings : []));
  const earlier = before(ctx, job);
  const again = found.find((finding) => earlier.some((mark) => same(mark, markOf(finding))));
  // Once a person is asked, the next review starts with nothing to compare with.
  const marks = again === undefined ? found.map(markOf) : [];
  ctx.deps.files.write(job.projectId, job.id, FILE, `${JSON.stringify({ round: job.round, marks })}\n`);
  return again === undefined ? outcome : { ...outcome, repeated: `${again.where}: ${again.problem}` };
}

export { withRepeats };
