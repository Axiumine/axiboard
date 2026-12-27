// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The cases of the eval of the factory's prompts (test/fixtures/factory-eval) and the world each one runs in: a small
// repository with a worktree of the job branch, and a job folder written by the functions the factory writes it with.
// No model is called here (factory-eval.ts).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { routeReviewers } from '../src/common/factory/route';
import { buildFile, checksFile, intakeFile, specFile } from '../src/common/factory/stage-files';
import type { FactoryJob, ModelAlias, ReviewerRole } from '../src/common/factory/types';
import { fieldsOf, isList } from '../src/common/unknown-values';
import { findBinary } from '../src/main/find-binary';
import { createJobFiles } from '../src/main/factory/job-files';
import type { JobFiles } from '../src/main/factory/job-files';
import { itemFile } from '../src/main/factory/stage-item';

const CASES_DIR = path.join(__dirname, '..', 'test', 'fixtures', 'factory-eval');
const ROLES: readonly ReviewerRole[] = ['code', 'security'];
const MODELS: readonly ModelAlias[] = ['haiku', 'sonnet', 'opus', 'fable'];

/** What the model must answer: the verdict, and for a finding the file, the text of the faulty line and words of which it must use one. */
interface Expected {
  answer: 'PASS' | 'CHANGES' | 'APPROVE' | 'ESCALATE';
  file?: string;
  defect?: string;
  words?: string[];
}

interface EvalCase {
  name: string;
  stage: 'review' | 'approve';
  role: ReviewerRole;
  item: { title: string; body: string };
  spec: { context: string; requirements: string[]; acceptance: { criterion: string; verify: string }[]; outOfScope: string[] };
  expect: Expected;
}

function text(value: unknown, what: string): string {
  if (typeof value !== 'string' || value === '') throw new Error(`${what} must be a text.`);
  return value;
}

function texts(value: unknown, what: string): string[] {
  if (!isList(value)) throw new Error(`${what} must be a list.`);
  return value.map((entry) => text(entry, what));
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[], what: string): T {
  const found = allowed.find((known) => known === value);
  if (found === undefined) throw new Error(`${what} must be one of ${allowed.join(', ')} (got ${JSON.stringify(value)}).`);
  return found;
}

function specOf(value: unknown, name: string): EvalCase['spec'] {
  const spec = fieldsOf(value);
  const list = isList(spec.acceptance) ? spec.acceptance : [];
  return {
    context: text(spec.context, `${name}: spec.context`),
    requirements: texts(spec.requirements, `${name}: spec.requirements`),
    acceptance: list.map((entry) => {
      const one = fieldsOf(entry);
      return { criterion: text(one.criterion, `${name}: criterion`), verify: text(one.verify, `${name}: verify`) };
    }),
    outOfScope: texts(spec.outOfScope, `${name}: spec.outOfScope`),
  };
}

function expectedOf(value: unknown, name: string): Expected {
  const expect = fieldsOf(value);
  const optional = (key: 'file' | 'defect'): Partial<Expected> => (expect[key] === undefined ? {} : { [key]: text(expect[key], `${name}: expect.${key}`) });
  return {
    answer: oneOf(expect.answer, ['PASS', 'CHANGES', 'APPROVE', 'ESCALATE'], `${name}: expect.answer`),
    ...optional('file'),
    ...optional('defect'),
    ...(expect.words === undefined ? {} : { words: texts(expect.words, `${name}: expect.words`) }),
  };
}

function readCase(name: string, dir: string): EvalCase {
  const raw = fieldsOf(JSON.parse(fs.readFileSync(path.join(dir, name, 'case.json'), 'utf8')));
  const item = fieldsOf(raw.item);
  return {
    name,
    stage: oneOf(raw.stage, ['review', 'approve'], `${name}: stage`),
    role: oneOf(raw.role, ROLES, `${name}: role`),
    item: { title: text(item.title, `${name}: item.title`), body: text(item.body, `${name}: item.body`) },
    spec: specOf(raw.spec, name),
    expect: expectedOf(raw.expect, name),
  };
}

/** Every case, by name; or only the one asked for. */
function loadCases(only?: string, dir = CASES_DIR): EvalCase[] {
  const names = fs.readdirSync(path.join(dir, 'cases')).sort((a, b) => a.localeCompare(b));
  if (only !== undefined && !names.includes(only)) throw new Error(`No eval case named ${only}: there are ${names.join(', ')}.`);
  return names.filter((name) => only === undefined || name === only).map((name) => readCase(name, path.join(dir, 'cases')));
}

/** The model of the case: the one asked for, else the one the factory gives the stage (the routing of a medium risk; the approver's default). */
function modelOf(one: EvalCase, approveDefault: ModelAlias, asked?: string): ModelAlias {
  if (asked !== undefined && asked !== '') return oneOf(asked, MODELS, 'The model');
  if (one.stage === 'approve') return approveDefault;
  const routed = routeReviewers('medium', one.role === 'security' ? ['security'] : [])[one.role];
  if (routed === undefined) throw new Error(`${one.name}: the factory routes no ${one.role} reviewer.`);
  return routed;
}

/**
 * Forgets the variables that point git at a repository (a hook sets them): the git of a case, and the factory's, which takes
 * the environment of the process, would commit there instead of in the temporary one.
 */
function leaveGitRepository(): void {
  const names = execFileSync(findBinary('git') ?? 'git', ['rev-parse', '--local-env-vars'], { encoding: 'utf8' }).split('\n');
  for (const name of names) Reflect.deleteProperty(process.env, name);
}

/** Git with none of the settings of the person (a signed commit would ask for their key). */
function git(cwd: string, args: string[]): string {
  const env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
  return execFileSync(findBinary('git') ?? 'git', ['-c', 'user.name=Eval', '-c', 'user.email=eval@example.invalid', ...args], { cwd, env, encoding: 'utf8' });
}

function commit(dir: string, message: string): string {
  git(dir, ['add', '-A']);
  git(dir, ['commit', '-qm', message]);
  return git(dir, ['rev-parse', 'HEAD']).trim();
}

/** The tests of the fixture, run for real: what checks.md says they printed is what they printed. */
function runChecks(worktree: string): string {
  const env = { ...process.env };
  // A test run started from inside node --test would report to its parent, and the runner's loader is not the fixture's.
  delete env.NODE_TEST_CONTEXT;
  delete env.NODE_OPTIONS;
  return execFileSync(process.execPath, ['--test', 'test/*.spec.js'], { cwd: worktree, env, encoding: 'utf8' });
}

/** The repository (main: the shared files and the base of the case) and the worktree of the job branch with the change. */
function makeRepo(one: EvalCase, root: string, dir: string): { folder: string; worktree: string; head: string } {
  const folder = path.join(root, 'repo');
  const worktree = path.join(root, 'worktree');
  const from = (part: string): string => path.join(dir, 'cases', one.name, part);
  fs.cpSync(path.join(dir, 'repo'), folder, { recursive: true });
  fs.cpSync(from('base'), folder, { recursive: true });
  git(folder, ['init', '-q', '-b', 'main']);
  commit(folder, 'chore: start');
  git(folder, ['worktree', 'add', '-q', '-b', 'job/001-eval', worktree]);
  fs.cpSync(from('change'), worktree, { recursive: true });
  return { folder, worktree, head: commit(worktree, `feat: ${one.item.title}`) };
}

function jobOf(one: EvalCase, repo: { folder: string; worktree: string }, model: ModelAlias): FactoryJob {
  const at = '2026-01-01T00:00:00.000Z';
  return {
    id: '001-eval',
    projectId: 'eval',
    seq: 1,
    item: { key: 'todo:1', source: 'todo', id: '1', title: one.item.title, body: one.item.body, provenance: { trusted: true } },
    folder: repo.folder,
    worktree: repo.worktree,
    stage: one.stage,
    level: 'pr',
    round: 1,
    roundLimit: 3,
    surfaces: one.role === 'security' ? ['security'] : [],
    reviewers: { [one.role]: model },
    reviews: {},
    baseBranch: 'main',
    branch: 'job/001-eval',
    dependsOn: [],
    costUsd: 0,
    createdAt: at,
    updatedAt: at,
  };
}

/** The files the earlier stages of the job would have left. The builder says every criterion is met: the model has to look. */
function writeJobFiles(one: EvalCase, job: FactoryJob, files: JobFiles, checks: { head: string; output: string }): void {
  const { spec, item } = one;
  const summary = [item.title];
  const changed = [`See the diff of ${item.title}.`];
  const written: [string, string][] = [
    ['item.md', itemFile(job.item)],
    ['intake.md', intakeFile({ decision: 'ACCEPT', risk: 'medium', surfaces: job.surfaces, rescoped: false, summary, scope: spec.requirements.join(' '), why: 'Small and clear.', questions: [], assumed: [], rest: [], dependsOn: [] }, job.item)],
    ['spec.md', specFile({ title: item.title, summary, context: spec.context, requirements: spec.requirements, acceptance: spec.acceptance, outOfScope: spec.outOfScope, assumptions: [], touches: [] }, job.item)],
    ['build.md', buildFile({ status: 'READY', summary, changes: changed, acceptance: spec.acceptance.map(({ criterion }) => ({ criterion, met: true, evidence: 'npm test passed, and read in the code.' })), validation: ['npm test: passed'], log: 'Built as the spec says.', blocked: '' }, 1)],
    ['round-1/checks.md', checksFile({ pass: true, exitCode: 0, seconds: 1, commit: checks.head, protected: [], scriptsChanged: false, logTail: checks.output.trim() }, 1)],
  ];
  for (const [name, content] of written) files.write(job.projectId, job.id, name, content);
}

/** The world of a case under `root` (an empty folder): the repository, the job and its folder. */
function buildWorld(one: EvalCase, root: string, model: ModelAlias, dir = CASES_DIR): { job: FactoryJob; files: JobFiles } {
  leaveGitRepository();
  const repo = makeRepo(one, root, dir);
  const job = jobOf(one, repo, model);
  const files = createJobFiles(path.join(root, 'jobs'));
  writeJobFiles(one, job, files, { head: repo.head, output: runChecks(repo.worktree) });
  return { job, files };
}

export { buildWorld, loadCases, modelOf };
export type { EvalCase, Expected };
