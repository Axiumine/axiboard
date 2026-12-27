// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// engine-lessons.ts: once a week, what the last jobs have in common (the rule `lessons`). One judge call reads what reviewers and people asked to
// change and why jobs stopped, and proposes up to three small changes to the repository. They go to the todos unmarked: nothing starts until
// the user marks one, and then it is built, checked and reviewed like any other work.
import { rulesOf } from '../../../shared/src/factory-rules';
import { FINAL_STAGES } from '../../common/factory/transitions';
import type { FactoryJob } from '../../common/factory/types';
import { fieldsOf, isList } from '../../common/unknown-values';
import { mayQueue } from './autopilot';
import { addDaySpend, dayLeft } from './engine-budget';
import type { EngineCtx } from './engine-core';
import { guard } from './engine-core';
import { addTodos, lessonsKey } from './engine-todos';
import { LESSONS_SCHEMA, lessonsPrompt } from './prompts-lessons';

const NOTE = 'lessons';
const WEEK_MS = 7 * 24 * 60 * 60_000;
const MIN_JOBS = 3;
const MAX_JOBS = 20;
const FILE_CHARS = 1500;
const RECORD_CHARS = 60_000;
const MAX_LESSONS = 3;
const TIMEOUT_MS = 10 * 60_000;
/** The files of a job that say what was wrong with it: what reviewers asked for, and what a person wrote. */
const TELLING = /^(?:round-\d+\/review-[\w-]+|feedback-\d+)\.md$/;

/** What went wrong in a job, or null when nothing did. */
function troubleOf(ctx: EngineCtx, job: FactoryJob): string | null {
  const { files } = ctx.deps;
  const told = files
    .list(job.projectId, job.id)
    .filter((name) => TELLING.test(name))
    .map((name) => ({ name, text: files.read(job.projectId, job.id, name) ?? '' }));
  const parts = told.filter(({ name, text }) => name.startsWith('feedback') || text.includes('VERDICT: CHANGES')).map(({ name, text }) => `${name}:\n${text.slice(0, FILE_CHARS)}`);
  if (job.question !== undefined) parts.push(`Why it ended or stopped: ${job.question.slice(0, FILE_CHARS)}`);
  return parts.length === 0 ? null : [`Job ${job.id}, "${job.item.title}", ${job.stage} after ${job.round} rounds`, ...parts].join('\n\n');
}

/** The jobs that ended, or stopped for a person, since the last look, with what went wrong in each. */
function recordOf(ctx: EngineCtx, projectId: string, since: string): Map<string, { title: string; trouble: string }> {
  const recent = ctx.deps.store.listJobs(projectId).filter((job) => job.updatedAt > since && (FINAL_STAGES.has(job.stage) || job.stage === 'needs-human' || job.stage === 'pr-ready'));
  const known = new Map<string, { title: string; trouble: string }>();
  for (const job of recent.slice(-MAX_JOBS)) {
    const trouble = troubleOf(ctx, job);
    if (trouble !== null) known.set(job.id, { title: job.item.title, trouble });
  }
  return known;
}

/** The lessons of the answer that two of the jobs show, as todos. */
function lessonTexts(structured: unknown, titles: Map<string, string>): string[] {
  const { lessons } = fieldsOf(structured);
  return (isList(lessons) ? lessons : [])
    .map(fieldsOf)
    .flatMap(({ change, jobs }) => {
      const seen = [...new Set(isList(jobs) ? jobs : [])].flatMap((id) => titles.get(String(id)) ?? []);
      return typeof change !== 'string' || change.trim() === '' || seen.length < 2 ? [] : [`Lesson: ${change.replace(/\s+/g, ' ').trim()} (seen in: ${seen.join('; ')})`];
    })
    .slice(0, MAX_LESSONS);
}

async function learn(ctx: EngineCtx, projectId: string, cwd: string, record: Map<string, { title: string; trouble: string }>): Promise<void> {
  const { deps } = ctx;
  const key = lessonsKey(projectId);
  const result = await deps.runAgent(projectId, {
    provider: 'claude',
    mode: 'judge',
    cwd,
    model: 'sonnet',
    effort: 'medium',
    addDirs: [],
    timeoutMs: TIMEOUT_MS,
    prompt: lessonsPrompt(
      [...record.values()]
        .map(({ trouble }) => trouble)
        .join('\n\n---\n\n')
        .slice(0, RECORD_CHARS),
    ),
    jsonSchema: JSON.stringify(LESSONS_SCHEMA),
    maxBudgetUsd: Math.min(deps.store.settings(projectId).budgets.judgeUsd, dayLeft(deps, projectId)),
    onKill: (kill) => {
      ctx.kills.set(key, kill);
    },
  });
  addDaySpend(deps, projectId, result.costUsd);
  if (!result.ok) throw new Error(result.error ?? 'It gave no answer.');
  const texts = lessonTexts(result.structured, new Map([...record].map(([id, { title }]) => [id, title])));
  if (texts.length === 0 || ctx.closed) return;
  addTodos(ctx, projectId, texts, false);
  const many = texts.length === 1 ? 'A lesson' : `${texts.length} lessons`;
  deps.notifyProject(projectId, `${many} from the last jobs in the todos. Mark what you want done, delete the rest.`);
}

/** Whether a look is due: a week after the last one, while the autopilot may work and the plan has room for it. */
function isDue(ctx: EngineCtx, projectId: string): boolean {
  const { store, now } = ctx.deps;
  if (!rulesOf(store.settings(projectId)).lessons || !mayQueue(ctx, projectId) || dayLeft(ctx.deps, projectId) <= 0) return false;
  const last = store.note(projectId, NOTE);
  return ctx.quotas.get(projectId)?.pausedBy === null && (typeof last !== 'string' || now().getTime() - Date.parse(last) >= WEEK_MS);
}

/** Starts the weekly look, beside the jobs: the tick does not wait for it. With too few jobs to compare it waits for more. */
function lookForLessons(ctx: EngineCtx, projectId: string): void {
  const { store, defaultFolder, now } = ctx.deps;
  const cwd = defaultFolder(projectId);
  if (cwd === null || !isDue(ctx, projectId)) return;
  const last = store.note(projectId, NOTE);
  const record = recordOf(ctx, projectId, typeof last === 'string' ? last : '');
  if (record.size < MIN_JOBS) return;
  // Written before the call: one that fails is tried again next week, not at every tick.
  store.saveNote(projectId, NOTE, now().toISOString());
  void guard(ctx, `lessons of ${projectId}`, () => learn(ctx, projectId, cwd, record)).finally(() => {
    ctx.kills.delete(lessonsKey(projectId));
  });
}

export { lookForLessons };
