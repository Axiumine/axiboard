// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Runs one case of the eval of the factory's prompts through the factory's own stage runner and Claude runner (so the
// prompts, the arguments and the schemas are the ones a job gets), and reads how the answer did. The program that is
// started is the caller's: the real claude, or a script that answers like it.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { defaultFactorySettings, defaultFolderSettings } from '../src/common/factory/settings';
import type { ApproveOutput, ReviewOutput } from '../src/common/factory/outputs';
import { reviewFile } from '../src/common/factory/stage-files';
import type { FactoryJob, FactorySettings, ModelAlias } from '../src/common/factory/types';
import { fieldsOf, messageOf } from '../src/common/unknown-values';
import type { AgentStageResult, AgentStageSpec } from '../src/main/factory/agent-stage';
import { runClaudeStage } from '../src/main/factory/claude-runner';
import { createGitOps } from '../src/main/factory/git-ops';
import { runGit } from '../src/main/factory/git-run';
import type { JobFiles } from '../src/main/factory/job-files';
import { writePatch } from '../src/main/factory/stage-review';
import { JUDGE_TIMEOUT_MS } from '../src/main/factory/stage-run';
import type { StageDeps } from '../src/main/factory/stage-run';
import { createStageRunner } from '../src/main/factory/stages';
import { buildPtyEnv } from '../src/main/pty-env';
import { runThroughShell } from '../src/main/shell-run';
import type { ShellRun, ShellResult } from '../src/main/shell-run';
import { buildWorld, modelOf } from './factory-eval-cases';
import type { EvalCase, Expected } from './factory-eval-cases';

/** How far from the faulty line a finding may point: a reviewer may name the comment of the faulty function. */
const LINE_SLACK = 2;

/** A case outlasts the factory's own limit on a judge, so the factory closes a slow run and the case stays in the report. */
const CASE_TIMEOUT_MS = JUDGE_TIMEOUT_MS + 60_000;

/** What the CLI says it used, from its result line. */
interface Usage {
  input: number;
  cacheWrite: number;
  cacheRead: number;
  output: number;
  models: string[];
}

interface CaseResult {
  name: string;
  stage: EvalCase['stage'];
  model: ModelAlias;
  /** Why the case did not pass; none when it did. */
  problems: string[];
  /** The answer in short, for a person. */
  said: string;
  usage: Usage;
  costUsd: number;
}

interface EvalOptions {
  /** The claude program. */
  binary: string;
  /** The shell it is started through, as a session of a project is. */
  shell: string;
  /** Every case runs on it; left out or empty, the factory's own. */
  model?: string;
  run?: (spec: ShellRun) => Promise<ShellResult>;
}

const numberIn = (value: unknown): number => (typeof value === 'number' ? value : 0);

/** The last result line of a stream-json output, as its fields. */
function resultFields(stdout: string): Record<string, unknown> {
  for (const line of stdout.split('\n').reverse()) {
    if (!line.includes('"result"')) continue;
    try {
      const parsed = fieldsOf(JSON.parse(line));
      if (parsed.type === 'result') return parsed;
    } catch {
      // Not a JSON line: look further back.
    }
  }
  return {};
}

function usageOf(stdout: string): Usage {
  const result = resultFields(stdout);
  const usage = fieldsOf(result.usage);
  return {
    input: numberIn(usage.input_tokens),
    cacheWrite: numberIn(usage.cache_creation_input_tokens),
    cacheRead: numberIn(usage.cache_read_input_tokens),
    output: numberIn(usage.output_tokens),
    models: Object.keys(fieldsOf(result.modelUsage)),
  };
}

/** Whether `where` names the file, at one of the lines (or a range) within reach of the faulty one. */
function pointsAt(where: string, file: string, line: number): boolean {
  const at = where.indexOf(file);
  if (at < 0) return false;
  const rest = where.slice(at + file.length);
  const digit = rest.search(/\d/);
  if (digit < 0) return false;
  const from = Number.parseInt(rest.slice(digit), 10);
  const after = rest.slice(digit + String(from).length);
  const to = after.startsWith('-') ? Number.parseInt(after.slice(1), 10) || from : from;
  return line >= from - LINE_SLACK && line <= to + LINE_SLACK;
}

const uses = (words: string[] | undefined, said: string): boolean => words === undefined || words.some((word) => said.toLowerCase().includes(word));

/** The problems of a review: the verdict, and for CHANGES a finding at the faulty line that says what is wrong. */
function gradeReview(expect: Expected, output: ReviewOutput, line: number): string[] {
  if (output.verdict !== expect.answer) return [`verdict ${output.verdict}, expected ${expect.answer}`];
  if (expect.answer === 'PASS') return output.findings.length === 0 ? [] : [`${output.findings.length} findings on a change with no fault`];
  const { file = '' } = expect;
  const there = output.findings.filter((finding) => pointsAt(finding.where, file, line));
  if (there.length === 0) return [`no finding at ${file}:${line} (got ${output.findings.map((one) => one.where).join(', ') || 'none'})`];
  // The problem only: a fix can name the right things about a fault it did not see.
  return there.some((one) => uses(expect.words, one.problem)) ? [] : [`the finding at the line does not say any of ${expect.words?.join(', ')}`];
}

function gradeApprove(expect: Expected, output: ApproveOutput): string[] {
  if (output.decision !== expect.answer) return [`decision ${output.decision}, expected ${expect.answer}`];
  // Only what says why it does not approve: a summary or a criterion that is met names the point whatever the reason.
  const unmet = output.acceptance.filter((one) => !one.met).map((one) => `${one.criterion} ${one.how}`);
  const said = [output.forHuman, output.why, ...unmet].join(' ');
  return uses(expect.words, said) ? [] : [`the answer does not say any of ${expect.words?.join(', ')}`];
}

/** The line of the file of the worktree that holds the faulty text. */
function defectLine(job: FactoryJob, expect: Expected): number {
  if (expect.file === undefined || expect.defect === undefined) return 0;
  const { defect } = expect;
  const lines = fs.readFileSync(path.join(job.worktree ?? '', expect.file), 'utf8').split('\n');
  const at = lines.findIndex((line) => line.includes(defect));
  if (at < 0) throw new Error(`${expect.file} has no line with ${defect}.`);
  return at + 1;
}

function evalSettings(job: FactoryJob, model: ModelAlias): FactorySettings {
  const base = defaultFactorySettings();
  return {
    ...base,
    models: { ...base.models, approve: model },
    folders: { [job.folder]: { ...defaultFolderSettings(), checkCommand: 'npm test' } },
  };
}

/** The dependencies of the stage runner for a case: real git and real files, no code graph, and one run of the model at most. */
function stageDeps(job: FactoryJob, files: JobFiles, model: ModelAlias, options: EvalOptions & { seen: (stdout: string) => void }): StageDeps {
  const settings = evalSettings(job, model);
  const run = options.run ?? runThroughShell;
  let first: AgentStageResult | null = null;
  const runAgent = async (spec: AgentStageSpec): Promise<AgentStageResult> => {
    // The factory tries a rate limit or a passing fault again: the eval spends one run a case, and keeps the first answer.
    if (first !== null) return { ...first, costUsd: 0 };
    const answer = await runClaudeStage(spec, {
      binary: options.binary,
      run: async (shellSpec) => {
        const result = await run(shellSpec);
        options.seen(result.stdout);
        return result;
      },
    });
    first = { ...answer, provider: 'claude' };
    return first;
  };
  const env = Object.fromEntries(Object.entries(buildPtyEnv(process.env)).flatMap(([name, value]) => (value === undefined ? [] : [[name, value]])));
  return {
    files,
    runAgent,
    sleep: async () => {},
    gitOps: createGitOps(runGit),
    graph: { forJob: () => Promise.resolve(null) },
    settings: () => settings,
    launchFor: () => Promise.resolve({ launch: { shell: options.shell }, env }),
    baseRef: () => Promise.resolve('main'),
    jobDir: (projectId, jobId) => files.dir(projectId, jobId),
    openItems: () => [],
  };
}

/** The review of the job by the factory's reviewer, and how it did. */
async function review(one: EvalCase, deps: StageDeps, job: FactoryJob): Promise<Pick<CaseResult, 'problems' | 'said' | 'costUsd'>> {
  const { outputs, costUsd } = await createStageRunner(deps).review(job);
  const output = outputs[one.role];
  if (output === undefined) return { problems: ['no review came back'], said: '', costUsd };
  const findings = output.findings.map((finding) => `${finding.where}: ${finding.problem}`).join(' | ');
  return { problems: gradeReview(one.expect, output, defectLine(job, one.expect)), said: `${output.verdict} ${findings}`.trim(), costUsd };
}

/** The approval of the job, after the diff and a passing review were written as the earlier stages write them. */
async function approve(one: EvalCase, deps: StageDeps, job: FactoryJob): Promise<Pick<CaseResult, 'problems' | 'said' | 'costUsd'>> {
  await writePatch(deps, job);
  const passed: ReviewOutput = { verdict: 'PASS', summary: ['No real problem found.'], findings: [], notes: [] };
  deps.files.write(job.projectId, job.id, 'round-1/review-code.md', reviewFile('code', passed));
  const { output, costUsd } = await createStageRunner(deps).approve(job);
  return { problems: gradeApprove(one.expect, output), said: `${output.decision} ${output.forHuman || output.why}`.trim(), costUsd };
}

/** One case in a temporary folder, removed afterwards. A run that fails is a case that did not pass, with its cost. */
async function runCase(one: EvalCase, options: EvalOptions): Promise<CaseResult> {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-eval-')));
  let usage = usageOf('');
  try {
    const model = modelOf(one, defaultFactorySettings().models.approve, options.model);
    const { job, files } = buildWorld(one, root, model);
    const deps = stageDeps(job, files, model, {
      ...options,
      seen: (stdout) => {
        usage = usageOf(stdout);
      },
    });
    const stage = one.stage === 'review' ? review : approve;
    const judged = await stage(one, deps, job).catch((error: unknown) => ({ problems: [messageOf(error)], said: '', costUsd: numberIn(fieldsOf(error).costUsd) }));
    return { name: one.name, stage: one.stage, model, usage, ...judged };
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

function caseLine(result: CaseResult): string {
  const { usage } = result;
  const tokens = `tokens in ${usage.input}, cache write ${usage.cacheWrite}, cache read ${usage.cacheRead}, out ${usage.output}`;
  const why = result.problems.length === 0 ? '' : ` | ${result.problems.join('; ')}`;
  const models = usage.models.length === 0 ? '' : `: ${usage.models.join(', ')}`;
  return `${result.problems.length === 0 ? 'PASS' : 'FAIL'} ${result.name} (${result.stage}, ${result.model}${models}), ${tokens}, $${result.costUsd.toFixed(4)}${why}\n     said: ${result.said.slice(0, 400)}`;
}

/** The report: a line a case, and the total. */
function report(results: CaseResult[]): string {
  const passed = results.filter((result) => result.problems.length === 0).length;
  const cost = results.reduce((sum, result) => sum + result.costUsd, 0);
  return [...results.map(caseLine), `${passed}/${results.length} passed, $${cost.toFixed(4)} as the CLI reports it`].join('\n');
}

export { CASE_TIMEOUT_MS, caseLine, gradeApprove, gradeReview, report, runCase };
export type { CaseResult };
