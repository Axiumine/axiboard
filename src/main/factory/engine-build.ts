// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The build and the gate of a job. After the builder says READY the engine looks at what it left (a clean tree, commit
// messages in the folder's format, no push outside the job branch); the gate runs the folder's checks and, when they
// pass on GitHub, the engine pushes the branch and opens the draft pull request. The builder never pushes. Every step can
// run again after a crash or a stop: a session id, a worktree and a pull request are saved as soon as they exist.
import type { BuildOutput } from '../../common/factory/outputs';
import { attributionProblems, commitProblems } from '../../common/factory/attribution';
import { checksFile } from '../../common/factory/stage-files';
import type { FactoryJob, StageProvider } from '../../common/factory/types';
import { runnerOf } from './agent-run';
import { gitFingerprint, remoteTouched } from './builder-guard';
import { heldByRedBase } from './engine-base';
import type { EngineCtx, Moved, Run } from './engine-core';
import {
  apply,
  baseRefFor,
  commit,
  currentJob,
  folderOf,
  guard,
  killOpts,
  needsHuman,
  outcomeMove,
  outdated,
  stackedParent,
  treeOf,
} from './engine-core';
import { stageOpts } from './engine-fallback';
import { alive } from './engine-guard';
import { recovered } from './engine-rounds';
import { cleanTitle, publicList, publicText } from './engine-text';
import type { EngineDeps } from './engine-types';
import { dependencyGone, mergeParent } from './engine-wait';
import { failureSignature, sameAgain } from './failure-signature';
import { costOf } from './stage-run';
import { rulesOf } from '../../../shared/src/factory-rules';

/** What the engine found wrong with a build that said READY: where the job goes instead of the gate. */
interface Verdict {
  t: Moved;
  patch?: Partial<FactoryJob>;
}

const SAFETY_QUESTION =
  'A branch or a tag on the remote changed while the builder ran, and it holds a commit of the job branch. Check what was pushed before anything else runs.';

const CONFIG_QUESTION =
  'The git config or the hooks of the repository changed while the builder ran. Check them before anything else runs: git runs what they name.';
const REMOTE_QUESTION =
  'On the remote, the job branch changed or a branch or tag was deleted while the builder ran, and the builder does not push. Check the remote before anything else runs.';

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
  // A merge whose result is no change at all leaves a clean tree: it is asked for by itself.
  if ((await gitOps.openMerge(worktree)) !== null) return ['The merge that is open in the worktree is not finished: resolve what is left and commit it.', ...problems];
  return (await gitOps.isClean(worktree))
    ? problems
    : ['The working tree has changes that are not committed.', ...problems];
}

/** The acceptance criteria the builder itself says are not met: the work is not READY. */
function unmetByBuilder(output: BuildOutput): string[] {
  return output.acceptance.filter(({ met }) => !met).map(({ criterion, evidence }) => `An acceptance criterion is not met: ${criterion} (${evidence})`);
}

const UNMET = 'The builder says that acceptance criteria are still not met after the last round. Its answer is in build.md.';

/** The failure of this round on the job, counted when the round before failed for the same reason. */
function failedFor(ctx: EngineCtx, job: FactoryJob, text: string): Partial<FactoryJob> {
  return recovered(ctx, job, { failure: sameAgain(currentJob(ctx, job).recovery?.failure, failureSignature(text)) });
}

/** The problems as a failed round of the gate, so the builder reads them as it reads the checks. */
async function failedRound(ctx: EngineCtx, job: FactoryJob, problems: string[], why?: string): Promise<Verdict> {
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
  return { t: outcomeMove(ctx, { ...job, stage: 'gate' }, { stage: 'gate', pass: false, ...(why === undefined ? {} : { why }) }), patch: { gate: 'FAIL', ...failedFor(ctx, job, text) } };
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

/** How the repository looked before a build: its branches and tags on the remote, and for an OpenCode builder its git config and hooks. */
interface Snapshot {
  refs: Record<string, string> | undefined;
  config: string | null;
}

async function snapshotOf(ctx: EngineCtx, job: FactoryJob, provider: StageProvider): Promise<Snapshot> {
  const onRemote = (await ctx.deps.repoOf(job.folder)) !== null;
  const refs = onRemote ? await ctx.deps.gitOps.remoteRefs(job.folder) : undefined;
  return { refs, config: provider === 'opencode' ? gitFingerprint(treeOf(job)) : null };
}

/** What the builder did that it may not, as the question the job stops with; null when it did none of it. */
async function brokenBy(ctx: EngineCtx, job: FactoryJob, before: Snapshot): Promise<string | null> {
  // First, and by reading files alone: a changed config or hook must not meet a git command.
  if (before.config !== null && gitFingerprint(treeOf(job)) !== before.config) return CONFIG_QUESTION;
  if (before.refs === undefined) return null;
  if (await pushedOffBranch(ctx, job, before.refs)) return SAFETY_QUESTION;
  if (before.config === null) return null;
  const watched = {
    repoDir: job.folder, worktree: treeOf(job), branch: branchOf(job), baseBranch: job.baseBranch, baseRef: await baseRefFor(ctx.deps, job),
    others: ctx.deps.store.listJobs(job.projectId).filter((other) => other.id !== job.id).map(branchOf),
  };
  return (await remoteTouched(ctx.deps.gitOps, watched, before.refs)) ? REMOTE_QUESTION : null;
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
async function inspect(ctx: EngineCtx, job: FactoryJob, output: BuildOutput): Promise<Verdict | null> {
  const problems = await buildProblems(ctx, job);
  const unmet = unmetByBuilder(output);
  if (problems.length + unmet.length === 0) return null;
  return failedRound(ctx, job, [...problems, ...unmet], problems.length === 0 ? UNMET : undefined);
}

type Built = Awaited<ReturnType<EngineDeps['stages']['build']>>;

/** The builder's conversation and who runs it. */
interface BuilderSession {
  job: FactoryJob;
  /** The conversation to start or resume; none yet for a provider that names its own (Codex). */
  sessionId: string | undefined;
  resume: boolean;
  agent: { provider: StageProvider; model: string };
}

/** The model a builder of Claude Code gets when its own did not make it. */
const STRONGER: Partial<Record<string, string>> = { haiku: 'sonnet', sonnet: 'opus' };

/** In how many rounds in a row the same failure came back. */
const repeatsOf = (ctx: EngineCtx, job: FactoryJob): number => currentJob(ctx, job).recovery?.failure?.times ?? 0;

/** Who builds this round: the settings' provider or the one in its place, with a stronger model on the last round, or when the same failure came back. */
function builderOf(run: Run, job: FactoryJob): BuilderSession['agent'] {
  const settings = run.ctx.deps.store.settings(job.projectId);
  const agent = runnerOf(settings, 'build', settings.models.build, stageOpts(run, job, 'build').instead);
  const stuck = job.round > 1 && (job.round >= job.roundLimit || repeatsOf(run.ctx, job) > 1);
  if (!stuck || agent.provider !== 'claude' || !rulesOf(settings).recover) return agent;
  return { ...agent, model: STRONGER[agent.model] ?? agent.model };
}

/**
 * The builder's session. Claude Code's id is chosen and saved before the run, and resumed only when it has run; Codex names its
 * thread once it starts (it is saved then, see saveThread), and a thread that exists is resumed. A job whose builder is now
 * another provider than the one that held the conversation starts a new one: a session is never resumed across providers.
 */
async function beginSession(run: Run, job: FactoryJob): Promise<BuilderSession> {
  const { deps } = run.ctx;
  const agent = builderOf(run, job);
  if (job.builderSessionId !== undefined && (job.builderProvider ?? 'claude') === agent.provider) {
    const ran = agent.provider !== 'claude' || job.round > 1 || deps.files.read(job.projectId, job.id, 'build.log') !== null;
    return { job, sessionId: job.builderSessionId, resume: ran, agent };
  }
  if (agent.provider === 'claude') {
    const sessionId = deps.newId();
    const saved = await commit(run, job, { kind: 'session', patch: { builderSessionId: sessionId, builderProvider: 'claude' } });
    return { job: saved, sessionId, resume: false, agent };
  }
  const saved = await commit(run, job, { kind: 'session', patch: { builderProvider: agent.provider }, drop: ['builderSessionId'] });
  return { job: saved, sessionId: undefined, resume: false, agent };
}

/** The conversation a provider named as it started: saved on the job at once, so a restart can resume it. */
function saveThread(run: Run, session: BuilderSession): (id: string) => void {
  return (id) => {
    if (outdated(run)) return;
    apply(run.ctx, session.job, { kind: 'session', patch: { builderSessionId: id, builderProvider: session.agent.provider }, silent: true });
  };
}

/** The builder's run, or what made it fail: the engine looks at the remote after either. */
async function runBuilder(run: Run, session: BuilderSession): Promise<{ res: Built } | { failure: unknown }> {
  try {
    const conflict = await run.ctx.deps.gitOps.openMerge(treeOf(session.job));
    const repeated = repeatsOf(run.ctx, session.job);
    const input = {
      ...(session.sessionId === undefined ? {} : { sessionId: session.sessionId }), resume: session.resume, agent: session.agent, ...(conflict === null ? {} : { conflict }),
      ...(repeated > 1 ? { repeated } : {}),
    };
    return { res: await run.ctx.deps.stages.build(session.job, input, { ...stageOpts(run, session.job), onSession: saveThread(run, session) }) };
  } catch (failure) {
    return { failure };
  }
}

/**
 * The builder did what it may not (whatever its answer was): the job waits for a person. Also when a person wrote to it
 * meanwhile, which starts the next build by itself: that one would take what was pushed for the state of the remote, and nobody would hear of it.
 */
async function reportPush(run: Run, job: FactoryJob, built: { res: Built } | { failure: unknown }, question: string): Promise<void> {
  const cost = 'res' in built ? built.res.costUsd : costOf(built.failure);
  run.ctx.deps.log(`factory: ${job.id}: ${question === SAFETY_QUESTION ? 'the remote received a commit of the job branch outside its branch' : question}`);
  const now = currentJob(run.ctx, job);
  const change = { kind: 'build', t: needsHuman(now, 'safety', question), cost, data: { status: 'PUSHED' } };
  if (!outdated(run)) await commit(run, job, change);
  else if (now.stage === 'build') apply(run.ctx, now, change);
}

/** A stacked job whose parent ended, or whose parent's branch conflicts, waits for a person instead of building. */
async function heldBeforeBuild(run: Run, job: FactoryJob): Promise<boolean> {
  if (await dependencyGone(run, job)) return true;
  const conflict = await mergeParent(run, job);
  if (conflict === null) return false;
  await commit(run, job, { kind: 'merge', t: conflict, data: { parent: true } });
  return true;
}

/** What a finished build saves on the job: the thread the provider names (when it names one), who built, and what the engine found. */
function builtPatch(session: BuilderSession, res: Built, verdict: Verdict | null): Partial<FactoryJob> {
  return { ...(res.sessionId === null ? {} : { builderSessionId: res.sessionId }), builderProvider: session.agent.provider, ...verdict?.patch };
}

async function buildStep(run: Run, job: FactoryJob): Promise<void> {
  const { ctx } = run;
  if (await heldBeforeBuild(run, job) || await heldByRedBase(run, job, killOpts(run))) return;
  const session = await beginSession(run, job);
  const before = await snapshotOf(ctx, session.job, session.agent.provider);
  const built = await runBuilder(run, session);
  const broken = await brokenBy(ctx, session.job, before);
  if (broken !== null) return reportPush(run, session.job, built, broken);
  if ('failure' in built) throw built.failure;
  const { res } = built;
  const verdict = res.output.status === 'READY' ? await inspect(ctx, job, res.output) : null;
  await commit(run, session.job, {
    kind: 'build',
    t: verdict?.t ?? outcomeMove(ctx, job, res.outcome),
    patch: builtPatch(session, res, verdict),
    cost: res.costUsd,
    data: { status: res.output.status },
  });
}

/** The lines of a section of spec.md (`## Requirements`), without the heading. */
function sectionLines(text: string, heading: string): string[] {
  const section = text.split('\n## ').find((part) => part.startsWith(`${heading}\n`));
  return section === undefined ? [] : section.split('\n').slice(1);
}

/**
 * The title of spec.md and what the change does, as bullets: its requirements (what must be true when it is done), else the
 * bullets of its summary (what the spec step noted).
 */
function specText(spec: string | null): { title: string | undefined; bullets: string[] } {
  const text = spec ?? '';
  const requirements = sectionLines(text, 'Requirements')
    .map((line) => /^\d+\. (.+)$/.exec(line)?.[1])
    .filter((requirement): requirement is string => requirement !== undefined)
    .map((requirement) => `- ${requirement}`);
  return {
    title: /^TITLE: (.+)$/m.exec(text)?.[1],
    bullets: requirements.length > 0 ? requirements : sectionLines(text, 'Summary').filter((line) => line.startsWith('- ')),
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
  const excerpt = publicList(spec.bullets);
  const assumed = publicText(job.recovery?.assumed?.text ?? '');
  const lines = [
    excerpt === '' ? '' : `What changes:\n${excerpt}`,
    ...(job.item.source === 'issue' ? [`Closes #${job.item.id}`] : []),
    ...(parentPr === undefined ? [] : [`Depends on #${parentPr}`]),
    assumed === '' ? '' : `Assumed, because the question was not answered in time: ${assumed}`,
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

type Checked = Awaited<ReturnType<EngineDeps['runGate']>> & { flaky: boolean };

/** Whether checks that failed run once more on the same commit: the command itself failed, and not for the reason of the round before. */
function worthAgain(ctx: EngineCtx, job: FactoryJob, { report, log }: Omit<Checked, 'flaky'>): boolean {
  if (report.pass || report.exitCode === 0 || report.protected.length > 0 || report.scriptsChanged) return false;
  return rulesOf(ctx.deps.store.settings(job.projectId)).recover && currentJob(ctx, job).recovery?.failure?.signature !== failureSignature(log);
}

/** The checks of the round. A test that fails now and then is no round of the builder: when they fail they run once more, and the first log is kept. */
async function checked(run: Run, job: FactoryJob): Promise<Checked> {
  const { ctx } = run;
  const first = await ctx.deps.runGate(job, 'round', killOpts(run));
  if (!worthAgain(ctx, job, first)) return { ...first, flaky: false };
  alive(run);
  ctx.deps.files.write(job.projectId, job.id, `round-${job.round}/checks-first.log`, first.log);
  const second = await ctx.deps.runGate(job, 'round', killOpts(run));
  return { ...second, flaky: second.report.pass };
}

const FLAKY_NOTE = 'The checks failed once on this commit and passed when they ran again: a test may be unstable.';

/** Says on the pull request that the checks passed only the second time. */
async function noteFlaky(ctx: EngineCtx, job: FactoryJob): Promise<void> {
  const { pr } = job;
  if (pr === undefined) return;
  await guard(ctx, `pull request ${pr.number}`, async () => {
    const repo = await ctx.deps.repoOf(job.folder);
    if (repo !== null) await ctx.deps.github.commentIssue(repo, pr.number, FLAKY_NOTE);
  });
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
  const { report, log, flaky } = await checked(run, job);
  deps.files.write(job.projectId, job.id, `round-${job.round}/checks.md`, checksFile(report, job.round));
  deps.files.write(job.projectId, job.id, `round-${job.round}/checks.log`, log);
  const published = report.pass ? await publish(run, job) : job;
  if (flaky) await noteFlaky(ctx, published);
  await commit(run, published, {
    kind: 'gate',
    t: outcomeMove(ctx, job, { stage: 'gate', pass: report.pass }),
    patch: report.pass ? { gate: 'PASS', ...recovered(ctx, job, { failure: { signature: '', times: 0 } }) } : { gate: 'FAIL', ...failedFor(ctx, job, log) },
    data: { pass: report.pass, exitCode: report.exitCode, ...(flaky ? { flaky } : {}) },
  });
}

export { branchOf, buildStep, gateStep, offBranch };
