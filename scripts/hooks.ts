#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
/*
 * The checks of the git hooks (.githooks/pre-commit and .githooks/pre-push call this). docs/quality-gates.md
 * has the whole pipeline and why each check runs where it does. pre-commit takes seconds; pre-push takes minutes, as it
 * runs the tests. Every check runs again when a version is tagged, and its release waits for them.
 *
 *   pre-commit  what the staged files can break, in seconds: secrets, Prettier, ESLint on the staged files
 *               (companion/ and server/ have their own), licence headers, code caps, shellcheck and actionlint (when installed).
 *   pre-push    the static checks of the whole tree side by side (typecheck, ESLint,
 *               Prettier, Knip, dependency-cruiser, code caps, secrets, companion/'s own when it or shared/ changed, and
 *               server/'s own, its tests and coverage too, when it, shared/ or the engine's code changed), then the two test suites with coverage, side by side too, and the gates of the coverage (every file at 100%)
 *               and of the type coverage (every tsconfig at 100%). CI runs the same checks again.
 *               With AXIBOARD_SKIP_SLOW_CHECKS=1 in the environment, without what loads a computer for minutes:
 *               ESLint on the whole tree (companion/'s and server/'s too), the tests and both coverage gates. pre-commit linted
 *               what changed, and the release runs them all.
 *   check       no hook (npm run check, by hand): the same tasks as pre-push, companion/ and server/ checked whatever changed.
 *
 *   node scripts/hooks.ts pre-commit|pre-push|check
 *
 * A release does not trust the hooks: every check here runs again for its tag.
 */
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { requiredNode, satisfies } from './check-node.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const NODE = process.execPath;
const TS = ['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON'];
const LINTED = /\.(?:[cm]?[jt]s|[jt]sx)$/;
const COMPANION = 'companion/';
const SERVER = 'server/';
/** The exit status of a task that checked nothing and says why (scripts/check-server.ts): no failure, and not `ok`. */
const SKIPPED = 77;
/** The apps of their own, each linted by its own ESLint. */
const APPS = [COMPANION, SERVER];
const HEADED = [/^(?:src|shared\/src|scripts|test|testing|companion|server)\/.*\.(?:ts|tsx|js|mjs|mts|cjs)$/, /^companion\/.*\.(?:kt|swift)$/, /^(?:agent-guard|btw-hook)\.js$/];
/** What may come before the header: a #! line, and the environment Jest reads from a file's first comment alone. */
const FIRST = /^#!|^\/\*\* @jest-environment /;
const UNHEADED = [/(^|\/)node_modules\//, /^test\/fixtures\//, /^testing\/classic\//, /\.generated\./];
const SPDX = '// SPDX-License-Identifier: GPL-3.0-only';
const COPYRIGHT = '// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni';
/** Set to 1, the pre-push hook leaves ESLint and the tests with coverage out. Nothing else reads it: not pre-commit, not `npm run check`. */
const SKIP_SLOW_CHECKS = 'AXIBOARD_SKIP_SLOW_CHECKS';
const ESLINT_CACHE = ['--cache', '--cache-location', 'node_modules/.cache/eslint/'];

interface Task {
  readonly name: string;
  readonly command: string;
  readonly args: readonly string[];
  readonly input?: string;
  /** The folder it runs in, from the root. Left out, the root. */
  readonly cwd?: string;
}

interface Done {
  readonly task: Task;
  readonly status: number | null;
  readonly output: string;
  readonly seconds: number;
}

/** What the hooks depend on, and what a test replaces: the repository, the optional tools, git's input. */
interface Context {
  /** The repository the hook runs in. */
  readonly root: string;
  /** Whether an optional tool (shellcheck, actionlint) is installed. */
  readonly has: (tool: string) => boolean;
  /** What git gave the pre-push hook on its standard input: one line per ref being pushed. */
  readonly refs: () => string;
  /** The version of the Node that runs the hook, as process.version gives it. */
  readonly node: string;
  /** The environment the hook reads its own variable from (SKIP_SLOW_CHECKS). */
  readonly env: NodeJS.ProcessEnv;
}

const bin = (root: string, name: string): string => join(root, 'node_modules', '.bin', name);
const script = (name: string, ...args: string[]): Task => ({ name, command: NODE, args: [...TS, `scripts/${name}`, ...args] });

function onPath(tool: string): boolean {
  // eslint-disable-next-line sonarjs/no-os-command-from-path -- `command -v` only asks the shell where a tool is
  return spawnSync('sh', ['-c', `command -v ${tool}`], { stdio: 'ignore' }).status === 0;
}

/** The staged files that are added, copied, modified or renamed, as paths from the root. */
function stagedFiles(root: string): string[] {
  // eslint-disable-next-line sonarjs/no-os-command-from-path -- git from the PATH, as every hook
  const out = execFileSync('git', ['diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z'], { cwd: root });
  return out
    .toString('utf8')
    .split('\0')
    .filter((file) => file !== '' && existsSync(join(root, file)));
}

/**
 * Of the staged files, those the commit itself brings. A merge stages all the other side changed: only what differs
 * from both sides is this commit's own. With no merge under way git does not know MERGE_HEAD, and all of them are.
 */
function ownFiles(staged: readonly string[], root: string): readonly string[] {
  try {
    // eslint-disable-next-line sonarjs/no-os-command-from-path -- git from the PATH, as every hook
    const out = execFileSync('git', ['diff', '--cached', '--name-only', '-z', 'MERGE_HEAD'], { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] });
    const notTheirs = new Set(out.toString('utf8').split('\0'));
    return staged.filter((file) => notTheirs.has(file));
  } catch {
    return staged;
  }
}

/** The files the commits of HEAD change since they left origin/main; undefined with no origin/main to compare with. */
function pushedFiles(root: string): string[] | undefined {
  try {
    // eslint-disable-next-line sonarjs/no-os-command-from-path -- git from the PATH, as every hook
    const out = execFileSync('git', ['diff', '--name-only', '--diff-filter=ACMR', '-z', 'origin/main...HEAD'], { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] });
    return out.toString('utf8').split('\0').filter(Boolean);
  } catch {
    return undefined;
  }
}

/** The caps (500 lines a file, 50 a function...) on these files, or on the whole tree. No list of exceptions. */
const capsTask = (files?: readonly string[]): Task => script('check-code-caps.ts', ...(files === undefined ? [] : ['--files', ...files]));

/** Staged files that need the licence header and do not start with it (after a line of FIRST). */
function missingHeaders(files: readonly string[], root: string = ROOT): string[] {
  return files.filter((file) => {
    if (!HEADED.some((pattern) => pattern.test(file)) || UNHEADED.some((pattern) => pattern.test(file))) return false;
    const text = readFileSync(join(root, file), 'utf8');
    const lines = text.split('\n', 3);
    const head = FIRST.test(text) ? lines.slice(1) : lines;
    return head[0] !== SPDX || head[1] !== COPYRIGHT;
  });
}

/** Prettier on the staged files, as .prettierrc.json says: it skips those it does not know and those of .prettierignore. */
const formatTask = (files: readonly string[], root: string): Task => ({ name: 'prettier', command: bin(root, 'prettier'), args: ['--check', '--ignore-unknown', ...files] });

/** ESLint on the staged files: the desktop's with the one of the root, an app's with its own, when it is installed. */
function lintTasks(files: readonly string[], root: string): Task[] {
  const linted = files.filter((file) => LINTED.test(file));
  const desktop = linted.filter((file) => APPS.every((app) => !file.startsWith(app)));
  const args = ['--max-warnings', '0', '--no-warn-ignored', ...ESLINT_CACHE];
  const tasks: Task[] = [];
  if (desktop.length > 0) tasks.push({ name: 'eslint', command: bin(root, 'eslint'), args: [...args, ...desktop] });
  for (const app of APPS) {
    const theirs = linted.filter((file) => file.startsWith(app)).map((file) => file.slice(app.length));
    const own = bin(join(root, app), 'eslint');
    if (theirs.length > 0 && existsSync(own)) tasks.push({ name: `eslint (${app})`, command: own, args: [...args, ...theirs], cwd: app });
  }
  return tasks;
}

function preCommitTasks(files: readonly string[], root: string = ROOT, has: Context['has'] = onPath): Task[] {
  // Those of templates/ are of the skills of the catalog: others' work, as the linters leave it.
  const shells = files.filter((file) => (file.endsWith('.sh') && !file.startsWith('templates/')) || file.startsWith('.githooks/'));
  const workflows = files.filter((file) => /^\.github\/workflows\/.+\.ya?ml$/.test(file));
  const own = ownFiles(files, root);
  const tasks: Task[] = [capsTask(own)];
  if (files.length > 0) tasks.push({ name: 'secrets', command: bin(root, 'secretlint'), args: ['--maskSecrets', ...files] });
  if (own.length > 0) tasks.push(formatTask(own, root));
  tasks.push(...lintTasks(files, root));
  if (shells.length > 0 && has('shellcheck')) tasks.push({ name: 'shellcheck', command: 'shellcheck', args: shells });
  if (workflows.length > 0 && has('actionlint')) tasks.push({ name: 'actionlint', command: 'actionlint', args: workflows });
  return tasks;
}

/** The static checks of the whole tree, with the ones of companion/ and server/ as `apps` says. */
function staticTasks(apps: readonly Task[], caps: Task, root: string): Task[] {
  // eslint-disable-next-line sonarjs/no-os-command-from-path -- git from the PATH, as every hook
  const tracked = execFileSync('git', ['ls-files', '-z'], { cwd: root }).toString('utf8').split('\0').filter(Boolean);
  return [
    { name: 'typecheck', command: 'npm', args: ['run', '--silent', 'typecheck'] },
    { name: 'eslint', command: 'npm', args: ['run', '--silent', 'lint'] },
    { name: 'prettier', command: 'npm', args: ['run', '--silent', 'format:check'] },
    script('check-knip.ts'),
    { name: 'dependency-cruiser', command: 'npm', args: ['run', '--silent', 'deps'] },
    caps,
    { name: 'secrets', command: bin(root, 'secretlint'), args: ['--maskSecrets', ...tracked] },
    ...apps,
  ];
}

/** The two test suites with coverage, side by side: each writes its report in a folder of its own. */
const MEASURED: Task[] = ['node', 'vitest'].map((suite) => ({ name: `tests with coverage (${suite})`, command: 'npm', args: ['run', '--silent', `test:coverage:${suite}`] }));

/** The static checks, then the tests with coverage, then the two coverage gates: 100% of every file, and of the types, which takes memory. */
function gated(statics: Task[]): Task[][] {
  return [statics, MEASURED, [script('check-coverage.ts'), script('check-type-coverage.ts')]];
}

/** The checks of the apps of their own, on a push: each reads git's refs to know whether it is reached. */
function appTasks(refs: string, companion: readonly string[], server: readonly string[]): Task[] {
  return [
    { ...script('check-companion.ts', ...companion), input: refs },
    { ...script('check-server.ts', ...server), input: refs },
  ];
}

function prePushTasks(refs: string, root: string = ROOT, { slow = true }: { readonly slow?: boolean } = {}): Task[][] {
  const caps = capsTask(pushedFiles(root));
  if (slow) return gated(staticTasks(appTasks(refs, [], []), caps, root));
  const statics = staticTasks(appTasks(refs, ['--no-lint'], ['--no-slow']), caps, root);
  return [statics.filter(({ name }) => name !== 'eslint')];
}

/** What `npm run check` runs: nothing is being pushed, so companion/ and server/ are checked whatever changed, their tests too. */
function checkTasks(root: string = ROOT): Task[][] {
  return gated(staticTasks([script('check-companion.ts', '--all'), script('check-server.ts', '--all')], capsTask(), root));
}

/**
 * The environment of the tasks: this process's, with colours on, without the variables that point git at a repository
 * (GIT_DIR, GIT_INDEX_FILE, GIT_WORK_TREE...: `git rev-parse --local-env-vars`). Git gives them to a hook; a test that
 * makes a repository of its own in a temporary folder would otherwise commit, configure and branch in this one.
 */
function taskEnvironment(root: string, env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  // eslint-disable-next-line sonarjs/no-os-command-from-path -- git from the PATH, as every hook
  const listed = execFileSync('git', ['rev-parse', '--local-env-vars'], { cwd: root }).toString('utf8');
  const local = new Set(listed.split('\n'));
  return { ...Object.fromEntries(Object.entries(env).filter(([name]) => !local.has(name))), FORCE_COLOR: '1' };
}

function run(task: Task, root: string, env: NodeJS.ProcessEnv): Promise<Done> {
  const started = performance.now();
  const child = spawn(task.command, task.args, { cwd: join(root, task.cwd ?? ''), env });
  let output = '';
  child.stdout.on('data', (chunk: Buffer) => (output += chunk.toString('utf8')));
  child.stderr.on('data', (chunk: Buffer) => (output += chunk.toString('utf8')));
  // A check that does not read its input may be gone before it is written: that is no failure of the hook.
  child.stdin.on('error', () => undefined);
  child.stdin.end(task.input ?? '');
  return new Promise((done) => {
    const finish = (status: number | null, extra = ''): void => {
      done({ task, status, output: output + extra, seconds: (performance.now() - started) / 1000 });
    };
    child.on('error', (error) => {
      finish(127, `${error.message}\n`);
    });
    child.on('close', (status) => {
      finish(status);
    });
  });
}

/** How a task ended, in the hook's list. */
function mark(status: number | null): string {
  if (status === SKIPPED) return 'skip';
  return status === 0 ? 'ok  ' : 'FAIL';
}

/** Runs each group's tasks side by side, the groups one after the other; stops after a group that fails. */
async function runGroups(hook: string, groups: readonly (readonly Task[])[], write: (text: string) => void, root: string = ROOT): Promise<number> {
  const started = performance.now();
  const env = taskEnvironment(root);
  for (const group of groups) {
    const results = await Promise.all(group.map((task) => run(task, root, env)));
    for (const { task, status, output, seconds } of results) {
      write(`${mark(status)} ${task.name} (${seconds.toFixed(1)}s)\n`);
      if (status !== 0) write(output.endsWith('\n') ? output : `${output}\n`);
    }
    if (results.some(({ status }) => mark(status) === 'FAIL')) {
      write(`${hook}: failed. Fix the above, or see docs/quality-gates.md.\n`);
      return 1;
    }
  }
  write(`${hook}: all checks passed in ${((performance.now() - started) / 1000).toFixed(1)}s\n`);
  return 0;
}

const STDERR = (text: string): void => {
  process.stderr.write(text);
};

/** What git gave the hook on its standard input. */
function readStdin(): string {
  return readFileSync(0, 'utf8');
}

/** The repository of this file, its tools and the process's own input and environment. */
const DEFAULTS: Context = { root: ROOT, has: onPath, refs: readStdin, node: process.version, env: process.env };

async function preCommit(write: (text: string) => void, root: string, has: Context['has']): Promise<number> {
  const files = stagedFiles(root);
  const missing = missingHeaders(files, root);
  if (missing.length > 0) {
    const list = missing.map((file) => `  ${file}\n`).join('');
    write(`pre-commit: the licence header is missing (AGENTS.md, Rules):\n${list}`);
    return 1;
  }
  return runGroups('pre-commit', [preCommitTasks(files, root, has)], write, root);
}

/** The checks of the whole tree, on the Node of CI (package.json, engines.node): another one fails them for reasons of its own. */
async function wholeTree(hook: 'pre-push' | 'check', write: (text: string) => void, { root, refs, node, env }: Omit<Context, 'has'>): Promise<number> {
  const range = requiredNode();
  if (!satisfies(node, range)) {
    write(`${hook}: Axiboard needs Node ${range}; this is Node ${node.replace(/^v/, '')}. Switch to it (.nvmrc).\n`);
    return 1;
  }
  if (hook === 'check') return runGroups(hook, checkTasks(root), write, root);
  const slow = env[SKIP_SLOW_CHECKS] !== '1';
  if (!slow) write(`${hook}: ${SKIP_SLOW_CHECKS}=1, so ESLint and the tests with coverage are left out. The release runs them, and npm run check does now.\n`);
  return runGroups(hook, prePushTasks(refs(), root, { slow }), write, root);
}

async function main(argv: readonly string[], write = STDERR, context: Partial<Context> = {}): Promise<number> {
  const { root, has, refs, node, env } = { ...DEFAULTS, ...context };
  const [hook] = argv;
  if (hook === 'pre-commit') return preCommit(write, root, has);
  if (hook === 'pre-push' || hook === 'check') return wholeTree(hook, write, { root, refs, node, env });
  write('usage: node scripts/hooks.ts pre-commit|pre-push|check\n');
  return 2;
}

export { checkTasks, main, missingHeaders, onPath, preCommitTasks, prePushTasks, readStdin, runGroups, taskEnvironment };

const entry = process.argv.at(1);
if (entry !== undefined && import.meta.url === pathToFileURL(resolve(entry)).href) {
  process.exitCode = await main(process.argv.slice(2));
}
