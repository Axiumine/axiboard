// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The build and the gate of a job. After the builder says READY the engine looks at what it left (a clean tree, commit
// messages in the folder's format, no push outside the job branch); the gate runs the folder's checks and, when they
// pass on GitHub, the engine pushes the branch and opens the draft pull request. The builder never pushes. Every step can
// run again after a crash or a stop: a session id, a worktree and a pull request are saved as soon as they exist.
import { attributionProblems, commitProblems } from '../../common/factory/attribution';
import { checksFile } from '../../common/factory/stage-files';
import type { FactoryJob } from '../../common/factory/types';
import type { EngineCtx, Moved, Run } from './engine-core';
import {
  apply,
  baseRefFor,
  commit,
  folderOf,
  killOpts,
  needsHuman,
  outcomeMove,
  stackedParent,
  treeOf,
} from './engine-core';
import { alive } from './engine-guard';
import { cleanTitle, publicText } from './engine-text';
import type { EngineDeps } from './engine-types';
import { dependencyGone, mergeParent } from './engine-wait';

/** What the engine found wrong with a build that said READY: where the job goes instead of the gate. */
interface Verdict {
  t: Moved;
  patch?: Partial<FactoryJob>;
}

const SAFETY_QUESTION =
  'A branch or a tag on the remote changed while the builder ran, and it holds a commit of the job branch. Check what was pushed before anything else runs.';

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

/** The branches and tags of the remote that point elsewhere than before (ref and commit), the job branch itself left out. */
function movedRefs(before: Record<string, string>, after: Record<string, string>, own: string): [string, string][] {
  return Object.entries(after).filter(([ref, oid]) => ref !== own && before[ref] !== oid);
}

/** A branch or a tag of the remote (the job branch apart) moved while the builder ran, to a commit the job branch holds: the builder pushed. */
async function pushedOffBranch(ctx: EngineCtx, job: FactoryJob, before: Record<string, string>): Promise<boolean> {
  const { gitOps } = ctx.deps;
  const after = await gitOps.remoteRefs(job.folder);
  const moved = movedRefs(before, after, `refs/heads/${branchOf(job)}`);
  if (moved.length === 0) return false;
  await gitOps.fetch(job.folder, moved.map(([ref]) => ref));
  const held = await Promise.all(moved.map(([, oid]) => gitOps.isAncestor(treeOf(job), oid, 'HEAD')));
  return held.some(Boolean);
}

/** The branch of the job: the one it names, or the one its id gives. */
function branchOf(job: FactoryJob): string {
  return job.branch ?? `job/${job.id}`;
}

const OFF_BRANCH = 'The builder moved HEAD off the job branch, so the commit that was checked is not the branch.';

/** HEAD of the worktree must be the tip of the job branch, or a push would not send what was checked; a problem, or null. */
async function offBranch(ctx: EngineCtx, job: FactoryJob): Promise<string | null> {
  const { gitOps } = ctx.deps;
  const worktree = treeOf(job);
  const [head, tip] = await Promise.all([
    gitOps.head(worktree),
    gitOps.resolveRef(worktree, `refs/heads/${branchOf(job)}`),
  ]);
  return head === tip ? null : OFF_BRANCH;
}

/** Looks at the work of a build that said READY; null when it can go to the gate. */
async function inspect(ctx: EngineCtx, job: FactoryJob): Promise<Verdict | null> {
  const problems = await buildProblems(ctx, job);
  return problems.length === 0 ? null : failedRound(ctx, job, problems);
}

/** What a failed stage run says it cost. */
function costOf(err: unknown): number {
  const cost = (err as { costUsd?: unknown } | null)?.costUsd;
  return typeof cost === 'number' ? cost : 0;
}

type Built = Awaited<ReturnType<EngineDeps['stages']['build']>>;

/** The builder's session: its id is saved before it starts, and it is resumed only when it has run. */
async function beginSession(run: Run, job: FactoryJob): Promise<{ job: FactoryJob; sessionId: string; resume: boolean }> {
  const { deps } = run.ctx;
  if (job.builderSessionId === undefined) {
    const sessionId = deps.newId();
    const saved = await commit(run, job, { kind: 'session', patch: { builderSessionId: sessionId } });
    return { job: saved, sessionId, resume: false };
  }
  const ran = job.round > 1 || deps.files.read(job.projectId, job.id, 'build.log') !== null;
  return { job, sessionId: job.builderSessionId, resume: ran };
}

/** The builder's run, or what made it fail: the engine looks at the remote after either. */
async function runBuilder(
  run: Run,
  session: { job: FactoryJob; sessionId: string; resume: boolean },
): Promise<{ res: Built } | { failure: unknown }> {
  try {
    const input = { sessionId: session.sessionId, resume: session.resume };
    return { res: await run.ctx.deps.stages.build(session.job, input, killOpts(run)) };
  } catch (failure) {
    return { failure };
  }
}

/** The builder pushed outside the job branch (whatever its answer was): the job waits for a person. */
async function reportPush(run: Run, job: FactoryJob, built: { res: Built } | { failure: unknown }): Promise<void> {
  const cost = 'res' in built ? built.res.costUsd : costOf(built.failure);
  run.ctx.deps.log(`factory: ${job.id}: the remote received a commit of the job branch outside its branch`);
  await commit(run, job, { kind: 'build', t: needsHuman(job, 'safety', SAFETY_QUESTION), cost, data: { status: 'PUSHED' } });
}

/** A stacked job whose parent ended, or whose parent's branch conflicts, waits for a person instead of building. */
async function heldBeforeBuild(run: Run, job: FactoryJob): Promise<boolean> {
  if (await dependencyGone(run, job)) return true;
  const conflict = await mergeParent(run, job);
  if (conflict === null) return false;
  await commit(run, job, { kind: 'merge', t: conflict, data: { parent: true } });
  return true;
}

async function buildStep(run: Run, job: FactoryJob): Promise<void> {
  const { ctx } = run;
  const { deps } = ctx;
  if (await heldBeforeBuild(run, job)) return;
  const session = await beginSession(run, job);
  const onRemote = (await deps.repoOf(job.folder)) !== null;
  const before = onRemote ? await deps.gitOps.remoteRefs(job.folder) : undefined;
  const built = await runBuilder(run, session);
  if (before !== undefined && (await pushedOffBranch(ctx, job, before))) return reportPush(run, session.job, built);
  if ('failure' in built) throw built.failure;
  const { res } = built;
  const verdict = res.output.status === 'READY' ? await inspect(ctx, job) : null;
  await commit(run, session.job, {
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

/** The title of the pull request: the spec's or the item's, without emoji and in 100 characters, and saying nothing about who wrote it. */
function pullRequestTitle(job: FactoryJob, specTitle: string | undefined): string {
  const title = [specTitle ?? '', job.item.title]
    .map(cleanTitle)
    .find((candidate) => candidate !== '' && attributionProblems(candidate).length === 0);
  return title ?? `Changes for job ${job.seq}`;
}

/** The title and the body of the draft pull request: sentences of the engine, and a short excerpt of the spec's summary. */
function pullRequestText(ctx: EngineCtx, job: FactoryJob): { title: string; body: string } {
  const spec = specText(ctx.deps.files.read(job.projectId, job.id, 'spec.md'));
  const parentPr = stackedParent(ctx, job)?.pr?.number;
  const excerpt = publicText(spec.bullets.join('\n'));
  const lines = [
    excerpt === '' ? '' : `What changes:\n${excerpt}`,
    ...(job.item.source === 'issue' ? [`Closes #${job.item.id}`] : []),
    ...(parentPr === undefined ? [] : [`Depends on #${parentPr}`]),
  ];
  return { title: pullRequestTitle(job, spec.title), body: lines.filter(Boolean).join('\n\n') };
}

/**
 * After a passing gate on GitHub: the branch goes to the remote and, the first time, the draft pull request opens (or the
 * open one of the branch is found again). The pull request is saved on the job as soon as it exists.
 */
async function publish(run: Run, job: FactoryJob): Promise<FactoryJob> {
  const { ctx } = run;
  const { deps } = ctx;
  const repo = await deps.repoOf(job.folder);
  if (repo === null) return job;
  const branch = branchOf(job);
  alive(run);
  await deps.gitOps.push(treeOf(job), branch);
  if (job.pr !== undefined) return job;
  alive(run);
  const base = stackedParent(ctx, job)?.branch ?? job.baseBranch;
  const pr =
    (await deps.github.findOpenPr(repo, branch)) ??
    (await deps.github.createDraftPr(repo, { base, head: branch, ...pullRequestText(ctx, job) }));
  return apply(ctx, job, { kind: 'pr', patch: { pr: { number: pr.number, url: pr.url } }, data: { number: pr.number }, silent: true });
}

async function gateStep(run: Run, job: FactoryJob): Promise<void> {
  const { ctx } = run;
  const { deps } = ctx;
  if (await dependencyGone(run, job)) return;
  const off = await offBranch(ctx, job);
  if (off !== null) {
    const verdict = await failedRound(ctx, job, [off]);
    await commit(run, job, { kind: 'gate', ...verdict, data: { pass: false, exitCode: 1 } });
    return;
  }
  const { report, log } = await deps.runGate(job, 'round', killOpts(run));
  deps.files.write(job.projectId, job.id, `round-${job.round}/checks.md`, checksFile(report, job.round));
  deps.files.write(job.projectId, job.id, `round-${job.round}/checks.log`, log);
  const published = report.pass ? await publish(run, job) : job;
  await commit(run, published, {
    kind: 'gate',
    t: outcomeMove(ctx, job, { stage: 'gate', pass: report.pass }),
    patch: { gate: report.pass ? 'PASS' : 'FAIL' },
    data: { pass: report.pass, exitCode: report.exitCode },
  });
}

export { branchOf, buildStep, gateStep, offBranch };
