#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Runs the Qodana scan of this repository on this computer (npm run qodana): the same scan, with the same qodana.yaml,
// that the release workflow runs on a version tag.
//
//   node scripts/qodana.mjs [qodana scan options...]
//
// It scans the repository it is run in: run it from the root of the repository, as npm run qodana does.
// - It checks what it needs first (git, Docker with a running daemon, the qodana CLI) and lists every one that is missing
//   in a single message.
// - QODANA_TOKEN comes from Infisical, then the repository's .env file, then the environment (scripts/qodana-token.mjs
//   says how). The token reaches `qodana scan` only through that child's environment: never a command line, never a file.
// - The scan reads a COPY of the files git knows (tracked, plus untracked and not ignored), made in a temporary folder
//   and committed there as a repository of its own: the .env file, node_modules and the build output never reach the
//   container, which holds the token. The one file git ignores that it needs is coverage/lcov.info (npm run
//   test:coverage, then npm run coverage:lcov), which is copied in. Results go to .qodana/results,
//   the cache to .qodana/cache (both in the
//   repository, which should ignore .qodana/).
//
// Exit status: the one of `qodana scan` (255 when a failure condition of qodana.yaml is reached), 1 for a prerequisite
// or a token that is missing.
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { resolveQodanaToken, TokenError } from './qodana-token.mjs';
import { run } from './run-program.mjs';

const RESULTS = join('.qodana', 'results');
export const BASELINE = '.qodana-baseline.sarif.json';
const CACHE = join('.qodana', 'cache');
// The merged lcov report of the test suites (scripts/merge-lcov.mjs): git ignores it, so it is copied on its own.
export const COVERAGE = join('coverage', 'lcov.info');
// Never copied, whatever git says: git's own folder, the results of an earlier scan, and every .env file.
const NEVER_COPIED = [/^\.git\//, /^\.qodana\//, /(^|\/)\.env($|\.)/];

/** @typedef {import('./run-program.mjs').RunProgram} RunProgram */
/** `qodana scan` with its arguments and the token; answers its status. @typedef {(args: string[], token: string) => number} Scan */
/** What a run is made with, replaced in tests. @typedef {{ root: string, run: RunProgram, scan: Scan }} Deps */

const SOURCES = {
  infisical: 'Infisical',
  'infisical-cli': 'the infisical CLI',
  'env-file': 'the .env file',
  environment: 'the environment',
};

/** @type {[command: string, args: string[], what: string][]} */
const PREREQUISITES = [
  ['git', ['--version'], 'git'],
  ['docker', ['version', '--format', '{{.Server.Version}}'], 'Docker, installed and with its daemon running'],
  ['qodana', ['--version'], 'the qodana CLI (https://www.jetbrains.com/help/qodana/qodana-cli.html)'],
];

/**
 * What is wrong with a CLI older than the image of qodana.yaml (the CLI warns "non-compatible linter"), or undefined.
 * @param {string} cliOutput
 * @param {string} yaml
 */
export function outdatedCli(cliOutput, yaml) {
  const tag = yaml.split('\n').find((line) => line.startsWith('image:'))?.split('@')[0].split(':').at(-1);
  const [imageMajor, imageMinor] = (tag ?? '').trim().split('.').map(Number);
  const version = cliOutput.split('\n')[0].split(' ').find((word) => word.split('.').length === 3 && word.split('.').every((part) => Number.isInteger(Number.parseInt(part, 10))));
  if (!Number.isInteger(imageMajor) || !Number.isInteger(imageMinor) || version === undefined) return undefined;

  const [major, minor] = version.split('.').map(Number);
  const older = major < imageMajor || (major === imageMajor && minor < imageMinor);
  return older ? `the qodana CLI ${imageMajor}.${imageMinor} or newer, for the image of qodana.yaml (this one is ${version})` : undefined;
}

/**
 * What is missing of the programs the scan needs, each described for the person who installs it.
 * @param {RunProgram} [runProgram]
 * @param {string} [yaml]
 */
export function missingPrerequisites(runProgram = run, yaml = '') {
  /** @type {string[]} */
  const missing = [];
  for (const [command, args, what] of PREREQUISITES) {
    const done = runProgram(command, args);
    if (done.status !== 0) missing.push(what);
    else if (command === 'qodana') missing.push(...[outdatedCli(done.stdout, yaml)].filter((what) => what !== undefined));
  }
  return missing;
}

/**
 * The files git knows in `root` and the scan may read, by path from `root`.
 * @param {string} root
 * @param {RunProgram} [runProgram]
 */
export function knownFiles(root, runProgram = run) {
  const listed = runProgram('git', ['-C', root, 'ls-files', '--cached', '--others', '--exclude-standard', '-z']);
  if (listed.status !== 0) throw new Error(`git ls-files failed in ${root}: ${listed.stderr.trim()}`);

  return listed.stdout.split('\0').filter((file) => file !== '' && !NEVER_COPIED.some((never) => never.test(file)));
}

/**
 * Copies `files` from `root` to `dest`. A file that is gone and a folder (a submodule) are left out. Answers the count.
 * @param {{ root: string, dest: string, files: string[] }} options
 */
export function copyFiles({ root, dest, files }) {
  let copied = 0;
  for (const file of files) {
    const from = join(root, file);
    const stat = lstatSync(from, { throwIfNoEntry: false });
    if (stat === undefined || stat.isDirectory()) continue;

    mkdirSync(dirname(join(dest, file)), { recursive: true });
    cpSync(from, join(dest, file), { verbatimSymlinks: true });
    copied += 1;
  }
  return copied;
}

/**
 * Copies the merged coverage report into `dest`, where Qodana reads it. Answers whether there was one.
 * @param {{ root: string, dest: string }} options
 */
export function copyCoverage({ root, dest }) {
  const from = join(root, COVERAGE);
  if (!existsSync(from)) return false;

  mkdirSync(dirname(join(dest, COVERAGE)), { recursive: true });
  cpSync(from, join(dest, COVERAGE));
  return true;
}

/**
 * Makes a repository of one commit of the copy, which Qodana asks for (the revision of a report, the files it may read).
 * `-f`: the copy holds only what was chosen, whatever a .gitignore or the user's own git configuration would say.
 * @param {string} dest
 * @param {RunProgram} [runProgram]
 */
export function commitCopy(dest, runProgram = run) {
  const author = ['-c', 'user.name=qodana', '-c', 'user.email=qodana@example.invalid'];
  const quiet = ['-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', '-c', 'core.fsmonitor=false'];
  /** @type {[name: string, args: string[]][]} */
  const steps = [
    ['init', ['init', '-q']],
    ['add', ['add', '-A', '-f']],
    ['commit', [...author, ...quiet, 'commit', '-q', '-m', 'scan']],
  ];

  for (const [name, args] of steps) {
    const done = runProgram('git', ['-C', dest, ...args]);
    if (done.status !== 0) throw new Error(`git ${name} failed in the copy: ${done.stderr.trim()}`);
  }
}

/**
 * The environment of the scan: the process's, without the Infisical settings, and the token.
 * @param {NodeJS.ProcessEnv} env
 * @param {string} token
 * @returns {NodeJS.ProcessEnv}
 */
export function scanEnvironment(env, token) {
  const kept = Object.entries(env).filter(([name]) => !name.startsWith('INFISICAL_'));
  return { ...Object.fromEntries(kept), QODANA_TOKEN: token };
}

/**
 * The baseline is a report with no results, as in the release (release.yml): every finding is new, and the baseline of
 * the project in Qodana Cloud is not used. The scan reads it from its copy, where it is when it is committed.
 * Arguments that name a baseline of their own win.
 * @param {string} root
 * @param {string[]} extra
 */
export function withBaseline(root, extra) {
  if (extra.includes('--baseline') || !existsSync(join(root, BASELINE))) return extra;
  return ['--baseline', BASELINE, ...extra];
}

/** @param {{ project: string, results: string, cache: string, extra: string[] }} options */
export function scanArguments({ project, results, cache, extra }) {
  return ['scan', '--project-dir', project, '--results-dir', results, '--cache-dir', cache, ...extra];
}

function describeFailure(/** @type {NodeJS.ErrnoException} */ error) {
  return error instanceof TokenError ? error.message : `${error.name} ${error.code ?? ''}`.trim();
}

/**
 * `qodana scan` in the terminal of this process. The token travels in the child's environment and nowhere else.
 * @type {Scan}
 */
function scan(args, token) {
  // eslint-disable-next-line sonarjs/no-os-command-from-path -- the qodana CLI from the PATH, as every hook of this repository
  const done = spawnSync('qodana', args, { stdio: 'inherit', env: scanEnvironment(process.env, token) });
  return done.status ?? 1;
}

/**
 * Scans a copy of the known files, which is gone when this returns or the process exits (a Ctrl-C included).
 * @param {{ root: string, extra: string[], token: string, deps: Deps }} options
 */
function scanCopy({ root, extra, token, deps }) {
  const copy = mkdtempSync(join(tmpdir(), 'axiboard-qodana-'));
  const remove = () => {
    rmSync(copy, { recursive: true, force: true });
  };
  process.once('exit', remove);

  try {
    const count = copyFiles({ root, dest: copy, files: knownFiles(root, deps.run) });
    commitCopy(copy, deps.run);
    const results = join(root, RESULTS);
    const cache = join(root, CACHE);
    mkdirSync(results, { recursive: true });
    mkdirSync(cache, { recursive: true });
    console.error(`qodana: scanning a copy of ${count} files; results in ${RESULTS}`);
    if (!copyCoverage({ root, dest: copy })) {
      console.error(`qodana: no ${COVERAGE}, so the coverage threshold cannot be met: run npm run test:coverage and npm run coverage:lcov first`);
    }

    return deps.scan(scanArguments({ project: copy, results, cache, extra }), token);
  } finally {
    remove();
    process.removeListener('exit', remove);
  }
}

/**
 * Answers the exit status. `deps` is for tests: `root`, `run`, `scan`.
 * @param {string[]} extra
 * @param {Partial<Deps>} [given]
 */
export async function main(extra, given = {}) {
  const deps = { root: process.cwd(), run, scan, ...given };

  const yaml = readFileSync(join(deps.root, 'qodana.yaml'), 'utf8');
  const missing = missingPrerequisites(deps.run, yaml);
  if (missing.length > 0) {
    const list = missing.map((what) => `  - ${what}`).join('\n');
    console.error(`qodana: missing prerequisites:\n${list}`);
    return 1;
  }

  const found = await resolveQodanaToken({ root: deps.root }).catch((/** @type {NodeJS.ErrnoException} */ error) => {
    console.error(`qodana: ${describeFailure(error)}`);
  });
  if (found === undefined) return 1;
  console.error(`qodana: QODANA_TOKEN from ${SOURCES[found.source]}`);

  return scanCopy({ root: deps.root, extra: withBaseline(deps.root, extra), token: found.token, deps });
}

/** A Ctrl-C ends the scan, and exiting through process.exit runs the 'exit' listener that removes the copy. */
export function interrupted() {
  process.exit(130);
}

// Run, not imported.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.once('SIGINT', interrupted);
  process.exitCode = await main(process.argv.slice(2)).catch((/** @type {NodeJS.ErrnoException} */ error) => {
    console.error(`qodana: ${describeFailure(error)}`);
    return 1;
  });
}
