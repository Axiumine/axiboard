// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The build and the gate of a job. After the builder says READY the engine looks at what it left (a clean tree, commit
// messages in the folder's format, a base branch that did not move); the gate runs the folder's checks and, when they
// pass on GitHub, the engine pushes the branch and opens the draft pull request. The builder never pushes.
import { attributionProblems, commitProblems } from '../../common/factory/attribution';
import { checksFile } from '../../common/factory/stage-files';
import type { FactoryJob } from '../../common/factory/types';
import type { EngineCtx, Moved, Run } from './engine-core';
import {
  baseRefFor,
  commit,
  folderOf,
  killOpts,
  needsHuman,
  outcomeMove,
  stackedParent,
  treeOf,
} from './engine-core';

/** What the engine found wrong with a build that said READY: where the job goes instead of the gate. */
interface Verdict {
  t: Moved;
  patch?: Partial<FactoryJob>;
}

const SAFETY_QUESTION =
  'The base branch on the remote changed while the builder ran, and the change is part of the job branch. Check what was pushed before anything else runs.';

/** The first line of a commit message. */
function subject(message: string): string {
  return message.split('\n', 1).join('');
}

/** What is wrong with the work the builder left: uncommitted changes, commit messages that break the rules. */
async function buildProblems(ctx: EngineCtx, job: FactoryJob): Promise<string[]> {
  const { gitOps } = ctx.deps;
  const worktree = treeOf(job);
  const style = folderOf(ctx, job).commitStyle;
  const messages = await gitOps.commitMessages(worktree, await baseRefFor(ctx.deps, job));
  const problems = messages.flatMap((message) =>
    commitProblems(message, style).map((problem) => `${subject(message)}: ${problem}`),
  );
  return (await gitOps.isClean(worktree))
    ? problems
    : ['The working tree has changes that are not committed.', ...problems];
}

/** The problems as a failed round of the gate, so the builder reads them as it reads the checks. */
async function failedRound(ctx: EngineCtx, job: FactoryJob, problems: string[]): Promise<Verdict> {
  const { deps } = ctx;
  const text = problems.join('\n');
  const report = {
    pass: false,
    exitCode: 1,
    seconds: 0,
    commit: await deps.gitOps.head(treeOf(job)),
    protected: [],
    scriptsChanged: false,
    logTail: text,
  };
  deps.files.write(job.projectId, job.id, `round-${job.round}/checks.md`, checksFile(report, job.round));
  deps.files.write(job.projectId, job.id, `round-${job.round}/checks.log`, `${text}\n`);
  return { t: outcomeMove(ctx, { ...job, stage: 'gate' }, { stage: 'gate', pass: false }), patch: { gate: 'FAIL' } };
}

/** The base branch on the remote moved to a commit the job branch holds: the builder pushed. */
async function pushedToBase(ctx: EngineCtx, job: FactoryJob, before: string | null): Promise<boolean> {
  const { gitOps } = ctx.deps;
  const after = await gitOps.remoteHead(job.folder, job.baseBranch);
  if (after === null || after === before) return false;
  await gitOps.fetch(job.folder, [job.baseBranch]);
  return gitOps.isAncestor(treeOf(job), after, 'HEAD');
}

/** Looks at the work of a build that said READY; null when it can go to the gate. */
async function inspect(ctx: EngineCtx, job: FactoryJob, before: string | null | undefined): Promise<Verdict | null> {
  if (before !== undefined && (await pushedToBase(ctx, job, before))) {
    return { t: needsHuman(job, 'safety', SAFETY_QUESTION) };
  }
  const problems = await buildProblems(ctx, job);
  return problems.length === 0 ? null : failedRound(ctx, job, problems);
}

async function buildStep(run: Run, job: FactoryJob): Promise<void> {
  const { ctx } = run;
  const { deps } = ctx;
  const resume = job.builderSessionId !== undefined;
  const sessionId = job.builderSessionId ?? deps.newId();
  const onRemote = (await deps.repoOf(job.folder)) !== null;
  const before = onRemote ? await deps.gitOps.remoteHead(job.folder, job.baseBranch) : undefined;
  const res = await deps.stages.build(job, { sessionId, resume }, killOpts(run));
  const verdict = res.output.status === 'READY' ? await inspect(ctx, job, before) : null;
  await commit(run, job, {
    kind: 'build',
    t: verdict?.t ?? outcomeMove(ctx, job, res.outcome),
    patch: { builderSessionId: res.sessionId, ...verdict?.patch },
    cost: res.costUsd,
    data: { status: res.output.status },
  });
}

/** The summary bullets and the title of spec.md. */
function specText(spec: string | null): { title: string | undefined; bullets: string[] } {
  const text = spec ?? '';
  const summary = text.split('\n## ').find((section) => section.startsWith('Summary\n')) ?? '';
  return {
    title: /^TITLE: (.+)$/m.exec(text)?.[1],
    bullets: summary.split('\n').filter((line) => line.startsWith('- ')),
  };
}

/** The title and the body of the draft pull request: the spec's words, or the item's when they say who wrote them. */
function pullRequestText(ctx: EngineCtx, job: FactoryJob): { title: string; body: string } {
  const spec = specText(ctx.deps.files.read(job.projectId, job.id, 'spec.md'));
  const parentPr = stackedParent(ctx, job)?.pr?.number;
  const tail = [
    ...(job.item.source === 'issue' ? [`Closes #${job.item.id}`] : []),
    ...(parentPr === undefined ? [] : [`Depends on #${parentPr}`]),
  ];
  const title = spec.title ?? job.item.title;
  const body = [spec.bullets.join('\n'), ...tail].filter(Boolean).join('\n\n');
  if (attributionProblems(`${title}\n${body}`).length === 0) return { title, body };
  return { title: job.item.title, body: tail.join('\n\n') };
}

/** After a passing gate on GitHub: the branch goes to the remote and, the first time, the draft pull request opens. */
async function publish(ctx: EngineCtx, job: FactoryJob): Promise<Partial<FactoryJob>> {
  const { deps } = ctx;
  const repo = await deps.repoOf(job.folder);
  if (repo === null) return {};
  const branch = job.branch ?? `job/${job.id}`;
  await deps.gitOps.push(treeOf(job), branch);
  if (job.pr !== undefined) return {};
  const base = stackedParent(ctx, job)?.branch ?? job.baseBranch;
  const pr = await deps.github.createDraftPr(repo, { base, head: branch, ...pullRequestText(ctx, job) });
  return { pr };
}

async function gateStep(run: Run, job: FactoryJob): Promise<void> {
  const { ctx } = run;
  const { deps } = ctx;
  const { report, log } = await deps.runGate(job, 'round');
  deps.files.write(job.projectId, job.id, `round-${job.round}/checks.md`, checksFile(report, job.round));
  deps.files.write(job.projectId, job.id, `round-${job.round}/checks.log`, log);
  const published = report.pass ? await publish(ctx, job) : {};
  await commit(run, job, {
    kind: 'gate',
    t: outcomeMove(ctx, job, { stage: 'gate', pass: report.pass }),
    patch: { gate: report.pass ? 'PASS' : 'FAIL', ...published },
    data: { pass: report.pass, exitCode: report.exitCode },
  });
}

export { buildStep, gateStep };
