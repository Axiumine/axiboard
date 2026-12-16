#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
/*
 * The checks of the git hooks (.githooks/pre-commit and .githooks/pre-push call this). docs/quality-gates.md
 * has the whole pipeline and why each check runs where it does. The hooks are quick, about a minute at most: the
 * tests, and all the rest, run when a version is tagged, and its release waits for them.
 *
 *   pre-commit  what the staged files can break, in seconds: secrets, ESLint on the staged files, licence
 *               headers, code caps, shellcheck and actionlint (when installed).
 *   pre-push    the static checks of the whole tree side by side (typecheck, the strict-types ratchet, ESLint,
 *               Knip, dependency-cruiser, code caps, secrets, the phone app when shared/ changed), then the
 *               tests with coverage and the coverage gate (every file at 100%, the baseline lists what is
 *               not yet). CI runs the same checks again, plus type coverage.
 *   check       no hook (npm run check, by hand): the same tasks as pre-push, with no refs to give the phone-app check.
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
const HEADED = /^(?:src|shared\/src|scripts|test|testing)\/.*\.(?:ts|tsx|js|mjs|mts|cjs)$|^(?:agent-guard|btw-hook)\.js$/;
const UNHEADED = [/(^|\/)node_modules\//, /^test\/fixtures\//, /^testing\/classic\//, /\.generated\./];
const SPDX = '// SPDX-License-Identifier: GPL-3.0-only';
const COPYRIGHT = '// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni';
const ESLINT_CACHE = ['--cache', '--cache-location', 'node_modules/.cache/eslint/'];

interface Task {
  readonly name: string;
  readonly command: string;
  readonly args: readonly string[];
  readonly input?: string;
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

/** Staged files that need the licence header and do not start with it (after a #! line). */
function missingHeaders(files: readonly string[], root: string = ROOT): string[] {
  return files.filter((file) => {
    if (!HEADED.test(file) || UNHEADED.some((pattern) => pattern.test(file))) return false;
    const lines = readFileSync(join(root, file), 'utf8').split('\n', 3);
    const head = lines[0]?.startsWith('#!') ? lines.slice(1) : lines;
    return head[0] !== SPDX || head[1] !== COPYRIGHT;
  });
}

function preCommitTasks(files: readonly string[], root: string = ROOT, has: Context['has'] = onPath): Task[] {
  const linted = files.filter((file) => LINTED.test(file));
  const shells = files.filter((file) => file.endsWith('.sh') || file.startsWith('.githooks/'));
  const workflows = files.filter((file) => /^\.github\/workflows\/.+\.ya?ml$/.test(file));
  const tasks: Task[] = [script('check-code-caps.ts')];
  if (files.length > 0) tasks.push({ name: 'secrets', command: bin(root, 'secretlint'), args: ['--maskSecrets', ...files] });
  if (linted.length > 0) {
    const args = ['--max-warnings', '0', '--no-warn-ignored', ...ESLINT_CACHE, ...linted];
    tasks.push({ name: 'eslint', command: bin(root, 'eslint'), args });
  }
  if (shells.length > 0 && has('shellcheck')) tasks.push({ name: 'shellcheck', command: 'shellcheck', args: shells });
  if (workflows.length > 0 && has('actionlint')) tasks.push({ name: 'actionlint', command: 'actionlint', args: workflows });
  return tasks;
}

function prePushTasks(refs: string, root: string = ROOT): Task[][] {
  // eslint-disable-next-line sonarjs/no-os-command-from-path -- git from the PATH, as every hook
  const tracked = execFileSync('git', ['ls-files', '-z'], { cwd: root }).toString('utf8').split('\0').filter(Boolean);
  const statics: Task[] = [
    { name: 'typecheck', command: 'npm', args: ['run', '--silent', 'typecheck'] },
    script('check-strict-types.ts'),
    { name: 'eslint', command: bin(root, 'eslint'), args: ['.', '--max-warnings', '0', '--concurrency', 'auto', ...ESLINT_CACHE] },
    script('check-knip.ts'),
    { name: 'dependency-cruiser', command: 'npm', args: ['run', '--silent', 'deps'] },
    script('check-code-caps.ts'),
    { name: 'secrets', command: bin(root, 'secretlint'), args: ['--maskSecrets', ...tracked] },
    { name: 'phone app (shared/)', command: NODE, args: ['scripts/pre-push-shared.mjs'], input: refs },
  ];
  // The tests are measured, and the coverage gate (the ratchet while .coverage-baseline.json lists files, 100% of every file when it lists none) reads the result.
  return [statics, [{ name: 'tests with coverage', command: 'npm', args: ['run', '--silent', 'test:coverage'] }], [script('check-coverage.ts')]];
}

/** What `npm run check` runs: the same as the pre-push hook (nothing is being pushed, so git gives no refs). */
function checkTasks(root: string = ROOT): Task[][] {
  return prePushTasks('', root);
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
  const child = spawn(task.command, task.args, { cwd: root, env });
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

/** Runs each group's tasks side by side, the groups one after the other; stops after a group that fails. */
async function runGroups(
  hook: string,
  groups: readonly (readonly Task[])[],
  write: (text: string) => void,
  root: string = ROOT,
): Promise<number> {
  const started = performance.now();
  const env = taskEnvironment(root);
  for (const group of groups) {
    const results = await Promise.all(group.map((task) => run(task, root, env)));
    for (const { task, status, output, seconds } of results) {
      write(`${status === 0 ? 'ok  ' : 'FAIL'} ${task.name} (${seconds.toFixed(1)}s)\n`);
      if (status !== 0) write(output.endsWith('\n') ? output : `${output}\n`);
    }
    if (results.some(({ status }) => status !== 0)) {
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
async function wholeTree(hook: 'pre-push' | 'check', write: (text: string) => void, { root, refs, node }: Omit<Context, 'has'>): Promise<number> {
  const range = requiredNode();
  if (!satisfies(node, range)) {
    write(`${hook}: Axiboard needs Node ${range}; this is Node ${node.replace(/^v/, '')}. Switch to it (.nvmrc).\n`);
    return 1;
  }
  return runGroups(hook, hook === 'check' ? checkTasks(root) : prePushTasks(refs(), root), write, root);
}

async function main(argv: readonly string[], write = STDERR, context: Partial<Context> = {}): Promise<number> {
  const { root = ROOT, has = onPath, refs = readStdin, node = process.version } = context;
  const [hook] = argv;
  if (hook === 'pre-commit') return preCommit(write, root, has);
  if (hook === 'pre-push' || hook === 'check') return wholeTree(hook, write, { root, refs, node });
  write('usage: node scripts/hooks.ts pre-commit|pre-push|check\n');
  return 2;
}

export { checkTasks, main, missingHeaders, onPath, preCommitTasks, prePushTasks, readStdin, runGroups, taskEnvironment };

const entry = process.argv.at(1);
if (entry !== undefined && import.meta.url === pathToFileURL(resolve(entry)).href) {
  process.exitCode = await main(process.argv.slice(2));
}
