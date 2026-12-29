#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Semgrep gate (npm run semgrep): the registry rulesets p/typescript, p/javascript, p/react, p/nodejsscan and
// p/secrets over the repository, run before a release (the Semgrep job of the workflow runs it on a version tag).
//
//   node scripts/semgrep.mjs                    only the findings NEW since the previous release tag fail the run
//   node scripts/semgrep.mjs --baseline REF     the same, against REF (a tag, a branch, a commit) instead
//   node scripts/semgrep.mjs --report           the whole repository, every finding counted, never a failure: how to measure
//   node scripts/semgrep.mjs --output FILE      also keeps Semgrep's JSON result in FILE
//   node scripts/semgrep.mjs --docker           the container even when a semgrep is installed
//
// The ratchet. The code base carries about 150 findings today, almost all of them the noise of nodejsscan's regex-DoS and
// timing-attack rules, so a gate that fails on any finding could never pass. What must never happen is a NEW finding
// reaching a release unseen. `--baseline-commit` does exactly that: Semgrep scans the files changed since the previous
// release tag, scans the same files at that tag in a git worktree of its own, and reports only what the first scan has
// and the second does not. It was chosen over a committed baseline file of today's findings for three reasons:
//   - both scans run the registry's rules of the day, so a rule the registry updates cannot fail a release on code nobody
//     touched (a committed list of findings would, every time a rule changes); the rulesets are not pinned, on purpose;
//   - there is nothing to keep up to date and nothing that can go stale: each release resets the baseline to itself;
//   - only the changed files are scanned, which takes seconds.
// A finding that is new and is not a problem is accepted where it is, in the code, with a reason that a review sees:
//   // nosemgrep: <rule id> -- why
// The tags and the history must be there (actions/checkout with fetch-depth: 0); without a previous release tag the run
// stops and says so, since there is nothing to compare to. CI names the last release that was PUBLISHED, with --baseline
// (.github/actions/semgrep): the tag of a release that a gate stopped would hide all it brought from the next one.
//
// Engine: a semgrep on the PATH, else Docker with the image pinned below by the digest of its multi-arch manifest. To move
// to a newer one: `docker buildx imagetools inspect semgrep/semgrep:<version>` (the "Digest:" line).
// There is no Electron-specific ruleset in the registry (p/electron and r/javascript.electron do not exist or are empty):
// p/nodejsscan carries its six electronjs rules, which is all there is.
//
// Exit status: 0 nothing new, 1 new findings, 2 a run that could not be made (no engine, no baseline, a usage error).
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { run } from './run-program.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const RULESETS = ['p/typescript', 'p/javascript', 'p/react', 'p/nodejsscan', 'p/secrets'];
export const IMAGE = 'semgrep/semgrep:1.190.0@sha256:7addb2e70ff1a67e571b3b5ace219c6148b3cb0ba533008a6e1cf5d6ef164402';

/** @typedef {import('./run-program.mjs').RunProgram} RunProgram */
/** @typedef {{ report: boolean, docker: boolean, baseline: string | undefined, output: string | undefined }} Options */
/** @typedef {'local' | 'docker'} Engine */
/** @typedef {{ engine: Engine, baseline: string | undefined, report: boolean, problem?: never }} Plan */
/** @typedef {(command: string, args: string[], quiet: boolean) => number} Scan */
/** What a run is made with, replaced in tests. @typedef {{ root: string, run: RunProgram, scan: Scan, now: () => number }} Deps */
/** Semgrep's JSON result, as far as this file reads it. @typedef {{ results: { check_id: string }[], errors: unknown[] }} Result */

/** @type {Record<string, 'report' | 'docker'>} */
const FLAGS = { '--report': 'report', '--docker': 'docker' };
/** @type {Record<string, 'baseline' | 'output'>} */
const VALUES = { '--baseline': 'baseline', '--output': 'output' };
const USAGE = 'usage: semgrep.mjs [--report] [--docker] [--baseline REF] [--output FILE]';

/**
 * The options of the command line. Throws an Error with the usage when one is not known or lacks its value.
 * @param {string[]} argv
 */
export function parseOptions(argv) {
  /** @type {Options} */
  const options = { report: false, docker: false, baseline: undefined, output: undefined };
  const rest = [...argv];

  while (rest.length > 0) {
    const arg = String(rest.shift());
    if (arg in FLAGS) options[FLAGS[arg]] = true;
    else if (arg in VALUES && rest.length > 0) options[VALUES[arg]] = rest.shift();
    else throw new Error(`${arg in VALUES ? 'No value for' : 'Unknown option'} ${arg}\n${USAGE}`);
  }
  return options;
}

/**
 * 'local' (a semgrep on the PATH), 'docker', or undefined when there is neither. `docker` forces the container.
 * @param {{ run: RunProgram, docker: boolean }} options
 * @returns {Engine | undefined}
 */
export function chooseEngine({ run: runProgram, docker }) {
  if (!docker && runProgram('semgrep', ['--version']).status === 0) return 'local';
  return runProgram('docker', ['version', '--format', '{{.Server.Version}}']).status === 0 ? 'docker' : undefined;
}

/**
 * The newest release tag (vX.Y.Z) before this commit: the one before it when this commit is itself tagged.
 * @param {string} root
 * @param {RunProgram} runProgram
 */
export function previousRelease(root, runProgram) {
  const git = (/** @type {string[]} */ ...args) => runProgram('git', ['-C', root, ...args]);
  const here = git('tag', '--points-at', 'HEAD', '--list', 'v[0-9]*').stdout.trim();
  const found = git('describe', '--tags', '--abbrev=0', '--match', 'v[0-9]*', here === '' ? 'HEAD' : 'HEAD^');

  return found.status === 0 ? found.stdout.trim() : undefined;
}

/**
 * The arguments of `semgrep`; with a `baseline`, a run that fails (--error) on what is new since it.
 * @param {{ baseline?: string | undefined, jsonOutput: string, target: string }} options
 */
export function semgrepArguments({ baseline, jsonOutput, target }) {
  const rulesets = RULESETS.flatMap((ruleset) => ['--config', ruleset]);
  // Not --quiet: it hides why a scan stopped (exit status 2, no result), and the log of a runner is all there is to read.
  const args = ['scan', ...rulesets, '--metrics', 'off', '--disable-version-check', '--json-output', jsonOutput];

  if (baseline !== undefined) args.push('--error', '--baseline-commit', baseline);
  return [...args, target];
}

/**
 * The git folder of a linked worktree lies outside it: the container needs it, at the same path, to read the history.
 * @param {string} root
 * @param {RunProgram} runProgram
 */
export function outsideGitDir(root, runProgram) {
  const answer = runProgram('git', ['-C', root, 'rev-parse', '--git-common-dir']);
  const dir = resolve(root, answer.stdout.trim());

  return answer.status === 0 && !dir.startsWith(root + sep) ? dir : undefined;
}

/** `--user`: this computer's user, so that what the container writes is that user's. None on Windows, which has no numbers. */
function userArguments() {
  return process.getuid === undefined || process.getgid === undefined ? [] : ['--user', `${process.getuid()}:${process.getgid()}`];
}

/**
 * Whether the container, as this computer's user, can write in a folder of that user. It cannot where Docker runs without
 * root (one of our runners): there the container's own root is that user, and any other number is nobody. Only the
 * refusal itself counts (status 1): a probe that did not run says nothing.
 * @param {string} out
 * @param {RunProgram} runProgram
 */
export function writesAsUser(out, runProgram) {
  const probe = ['sh', '-c', 'touch /out/probe && rm /out/probe'];
  return runProgram('docker', ['run', '--rm', ...userArguments(), '-v', `${out}:/out`, IMAGE, ...probe]).status !== 1;
}

/**
 * The arguments of `docker run` for `semgrep`: the repository at /src, the results folder at /out.
 * @param {{ root: string, out: string, gitDir: string | undefined, semgrep: string[], asUser?: boolean }} options
 */
export function dockerArguments({ root, out, gitDir, semgrep, asUser = true }) {
  const mounts = ['-v', `${root}:/src`, '-v', `${out}:/out`, ...(gitDir === undefined ? [] : ['-v', `${gitDir}:${gitDir}`])];
  const user = asUser ? userArguments() : [];
  // The mounted folders belong to another user than the container's, which git refuses unless it is told they are safe.
  const git = ['GIT_CONFIG_COUNT=1', 'GIT_CONFIG_KEY_0=safe.directory', 'GIT_CONFIG_VALUE_0=*'];
  const env = ['HOME=/tmp', 'SEMGREP_SEND_METRICS=off', ...git].flatMap((setting) => ['-e', setting]);

  return ['run', '--rm', ...user, ...env, ...mounts, '-w', '/src', IMAGE, 'semgrep', ...semgrep];
}

/**
 * The lines that say what a run found: how many, which rules, how long, and what Semgrep could not read.
 * @param {Result} result
 * @param {{ seconds: number, baseline: string | undefined }} about
 */
export function summarize({ results, errors }, { seconds, baseline }) {
  /** @type {Map<string, number>} */
  const counts = new Map();
  for (const { check_id: rule } of results) counts.set(rule, (counts.get(rule) ?? 0) + 1);

  const what = baseline === undefined ? 'finding(s)' : `new finding(s) since ${baseline}`;
  const lines = [`semgrep: ${results.length} ${what}, in ${seconds.toFixed(1)}s`];
  for (const [rule, count] of [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))) {
    lines.push(`  ${String(count).padStart(4)}  ${rule}`);
  }
  if (errors.length > 0) lines.push(`semgrep: ${errors.length} file(s) or rule(s) could not be scanned (a syntax Semgrep does not read, a timeout)`);
  return lines;
}

/**
 * Runs the engine in this terminal. `quiet`: without its findings (a report prints its counts, not 150 findings).
 * @type {Scan}
 */
function scan(command, args, quiet) {
  /** @type {import('node:child_process').StdioOptions} */
  const stdio = quiet ? ['ignore', 'ignore', 'inherit'] : 'inherit';
  return spawnSync(command, args, { stdio }).status ?? 2;
}

/**
 * Runs the scan with the engine; answers its status.
 * @param {{ plan: Plan, root: string, out: string, deps: Deps }} run
 */
function execute({ plan, root, out, deps }) {
  const { engine, baseline } = plan;
  if (engine === 'local') {
    return deps.scan('semgrep', semgrepArguments({ baseline, jsonOutput: `${out}/result.json`, target: '.' }), plan.report);
  }

  const semgrep = semgrepArguments({ baseline, jsonOutput: '/out/result.json', target: '.' });
  const gitDir = outsideGitDir(root, deps.run);
  // Fetched first, with no time limit: the probe has one. Without a network, the image that is there will do.
  deps.scan('docker', ['pull', '--quiet', IMAGE], true);
  const asUser = writesAsUser(out, deps.run);
  return deps.scan('docker', dockerArguments({ root, out, gitDir, semgrep, asUser }), plan.report);
}

function fail(/** @type {string} */ message) {
  console.error(`semgrep: ${message}`);
  return 2;
}

const NO_ENGINE = 'neither semgrep (pipx install semgrep, brew install semgrep) nor Docker with a running daemon is available';
const NO_DOCKER = 'Docker is not installed or its daemon is not running';
const NO_BASELINE = 'no release tag (vX.Y.Z) before this commit to compare to: fetch the tags and the history (git fetch --tags --unshallow), ' + 'name a commit with --baseline REF, or measure with --report';

/**
 * The engine and what to compare to (nothing with --report, else --baseline, else the previous release), or a problem.
 * @param {Options} options
 * @param {Deps} deps
 * @returns {Plan | { problem: string }}
 */
function planOf(options, deps) {
  const engine = chooseEngine({ run: deps.run, docker: options.docker });
  if (engine === undefined) return { problem: options.docker ? NO_DOCKER : NO_ENGINE };

  const baseline = options.report ? undefined : (options.baseline ?? previousRelease(deps.root, deps.run));
  return !options.report && baseline === undefined ? { problem: NO_BASELINE } : { engine, baseline, report: options.report };
}

/**
 * One scan and what it says. Answers the status: Semgrep's, which is 1 for a new finding, or 0 for a report.
 * @param {{ plan: Plan, options: Options, deps: Deps, out: string }} run
 */
function scanAndSay({ plan, options, deps, out }) {
  const started = deps.now();
  const status = execute({ plan, root: deps.root, out, deps });
  const seconds = (deps.now() - started) / 1000;
  const file = `${out}/result.json`;

  if (!existsSync(file)) {
    fail(`no result: semgrep exited with ${status}`);
    return status === 0 ? 2 : status;
  }

  console.error(summarize(JSON.parse(readFileSync(file, 'utf8')), { seconds, baseline: plan.baseline }).join('\n'));
  if (options.output) copyFileSync(file, options.output);
  return plan.report ? 0 : status;
}

/**
 * Where the folder of the result is made: the runner's own temporary folder in GitHub Actions, this computer's otherwise.
 * On one of our runners the container does not see the job's /tmp: Semgrep wrote its result where the job could not read
 * it, and the gate failed with nothing found.
 */
const temporaryFolder = () => process.env.RUNNER_TEMP || tmpdir();

/**
 * Answers the exit status. `deps` is for tests: `root`, `run`, `scan`, `now`.
 * @param {string[]} argv
 * @param {Partial<Deps>} [given]
 */
export async function main(argv, given = {}) {
  const deps = { root: ROOT, run, scan, now: () => performance.now(), ...given };
  const options = parseOptions(argv);
  const plan = planOf(options, deps);
  if (plan.problem !== undefined) return fail(plan.problem);

  const out = mkdtempSync(`${temporaryFolder()}${sep}axiboard-semgrep-`);
  try {
    return scanAndSay({ plan, options, deps, out });
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
}

// Run, not imported.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main(process.argv.slice(2)).catch((/** @type {Error} */ error) => {
    console.error(`semgrep: ${error.message}`);
    return 2;
  });
}
