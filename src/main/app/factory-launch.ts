// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How the software factory runs a program out of sight, for a project and a folder: the shell, the environment files, the
// project's variables and Claude account of a session started there (as app/cli-run-context.ts does for the prompt
// improver), then what runs through it: the check command of the gate, the setup command of a worktree and the `claude`
// of a stage. Everything main.ts has is read through the deps; nothing here imports Electron.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { protectedChanges } from '../../common/factory/escalation';
import { defaultFolderSettings, effectiveProtectedPaths } from '../../common/factory/settings';
import type { FactoryJob, FactorySettings, FolderSettings } from '../../common/factory/types';
import { sandboxSettings } from '../factory/claude-sandbox';
import type { GitLayout } from '../factory/codex-args';
import { baseRefFor } from '../factory/engine-core';
import type { EngineDeps } from '../factory/engine-types';
import { effectiveCheck } from '../factory/folder-detect';
import { runGate, runOwnOutput } from '../factory/gate';
import type { createGitOps } from '../factory/git-ops';
import type { Launch } from '../shell-run';
import type { FactoryIo, FactoryWiringDeps } from './factory-wiring-types';
import { messageIn } from '../../common/unknown-values';

export type LaunchDeps = Pick<FactoryWiringDeps, 'projects' | 'claudeAccounts' | 'shell' | 'cleanPtyEnv' | 'isTokenVar' | 'log'>;

export interface Launched {
  launch: Launch | null;
  env: Record<string, string>;
}

/** The check command and the setup command may run this long. */
const COMMAND_TIMEOUT_MS = 30 * 60 * 1000;
const TAIL_CHARS = 600;
/** The places a user's own `claude` may be, when the app's PATH does not hold them (an app opened from the Finder). */
const HOME_BINS = ['.local/bin', '.claude/local', '.npm-global/bin', '.bun/bin', '.volta/bin'];
const CLAUDE_NAMES = ['claude', 'claude.exe', 'claude.cmd'];
const CODEX_NAMES = ['codex', 'codex.exe', 'codex.cmd'];
/** Where a Codex may be besides the user's own folders: Homebrew, and the usual prefix of a package manager. */
const CODEX_SYSTEM_BINS = ['/opt/homebrew/bin', '/usr/local/bin'];

/** The account the project's Claude sessions run under, when it is one the app knows. */
function accountOf(deps: Pick<LaunchDeps, 'projects' | 'claudeAccounts'>, projectId: string): string | null {
  const id = deps.projects.claudeAccountOf(projectId);
  return id !== null && deps.claudeAccounts.has(id) ? id : null;
}

/** The CLAUDE_CONFIG_DIR of the project's account: null for ~/.claude, undefined when the project has none and runs on the app's own. */
export function configDirOf(deps: Pick<LaunchDeps, 'projects' | 'claudeAccounts'>, projectId: string): string | null | undefined {
  const id = accountOf(deps, projectId);
  return id === null ? undefined : deps.claudeAccounts.configDir(id);
}

/** The environment files and the variables of the project in a folder; what cannot be read is left out. */
async function projectEnvironment(deps: LaunchDeps, projectId: string, cwd: string): Promise<{ files: string[]; variables: Record<string, string | undefined> }> {
  try {
    const files = await deps.projects.envFilesFor(projectId, cwd);
    const context = deps.projects.launchContext(projectId, cwd);
    return { files, variables: context !== null && context.addDirs.length > 0 ? context.env : {} };
  } catch (err) {
    deps.log.warn('[factory] environment files', messageIn(err));
    return { files: [], variables: {} };
  }
}

/** The shell a session of the folder has. One inside WSL cannot be run out of sight: the computer's own, then. */
function shellOf({ shell }: LaunchDeps, cwd: string): { path: string; args: string[] } {
  const chosen = shell.resolveShell(shell.effectiveShellProfileId(cwd));
  const { path: shellPath, args = [] } = shell.isWslShell(chosen.path) ? shell.resolveShell('auto') : chosen;
  return { path: shellPath, args: [...args] };
}

/** The variables that are set, without the ones that hold a token. */
function plainVariables(deps: LaunchDeps, variables: Record<string, string | undefined>): Record<string, string> {
  const entries = Object.entries(variables).filter((entry): entry is [string, string] => entry[1] !== undefined && !deps.isTokenVar(entry[0]));
  return Object.fromEntries(entries);
}

/** The launch and the environment of a run for the project in `cwd`: like a session of that folder, with the project's account. */
export function createLaunchFor(deps: LaunchDeps): (projectId: string, cwd: string) => Promise<Launched> {
  return async (projectId, cwd) => {
    const { files, variables } = await projectEnvironment(deps, projectId, cwd);
    const shell = shellOf(deps, cwd);
    const configDir = configDirOf(deps, projectId);
    const accountPrefix = configDir !== undefined && deps.claudeAccounts.ids().length > 1 ? deps.shell.claudeAccountPrefix(shell.path, configDir) : '';
    return {
      launch: { shell: shell.path, extraArgs: shell.args, envFiles: files, accountPrefix },
      env: { ...plainVariables(deps, deps.cleanPtyEnv), ...plainVariables(deps, variables), ...(configDir ? { CLAUDE_CONFIG_DIR: configDir } : {}) },
    };
  };
}

/** The folder's settings, the defaults for a folder with none. */
function folderOf(settings: FactorySettings, folder: string): FolderSettings {
  return settings.folders[folder] ?? defaultFolderSettings();
}

/** What runs a command in a job's worktree. */
export interface RunDeps {
  store: Pick<EngineDeps['store'], 'settings' | 'getJob'>;
  repoOf: EngineDeps['repoOf'];
  gitOps: ReturnType<typeof createGitOps>;
  launchFor: (projectId: string, cwd: string) => Promise<Launched>;
  io: Pick<FactoryIo, 'runShell' | 'now'>;
}

function worktreeOf(job: FactoryJob): string {
  if (job.worktree === undefined) throw new Error('The job has no worktree yet.');
  return job.worktree;
}

/** The check command of the job's folder over its worktree: the folder's settings say what runs (or, with none set, the repository of the folder), never the branch. */
export function createGateRunner(deps: RunDeps): EngineDeps['runGate'] {
  return async (job, _purpose, opts) => {
    const folder = folderOf(deps.store.settings(job.projectId), job.folder);
    const worktree = worktreeOf(job);
    const { launch, env } = await deps.launchFor(job.projectId, worktree);
    const spec = { worktree, baseRef: await baseRefFor(deps, job), command: effectiveCheck(folder.checkCommand, job.folder).command, timeoutMs: COMMAND_TIMEOUT_MS, protectedPaths: effectiveProtectedPaths(folder), launch, env, ...opts };
    return runGate(spec, { run: deps.io.runShell, gitOps: deps.gitOps, now: () => deps.io.now().getTime(), protectedChanges });
  };
}

/** The last words of what a command printed. */
const tailOf = (text: string): string => text.trim().slice(-TAIL_CHARS);

/** The folder's setup command, run once in a new worktree; no command is a success. */
export function createSetup(deps: RunDeps): EngineDeps['setupWorktree'] {
  return async (job, opts) => {
    const command = folderOf(deps.store.settings(job.projectId), job.folder).setupCommand.trim();
    if (command === '') return { ok: true };
    const worktree = worktreeOf(job);
    const { launch, env } = await deps.launchFor(job.projectId, worktree);
    const result = await runOwnOutput(deps.io.runShell, { cwd: worktree, env, timeoutMs: COMMAND_TIMEOUT_MS, launch, ...opts }, command);
    if (result.code === 0 && result.started) return { ok: true };
    const how = result.timedOut ? 'did not end in time' : `failed (exit code ${result.code})`;
    const printed = tailOf(result.started ? result.stdout + result.stderr : 'the shell did not run the command');
    return { error: `The setup command ${how}: ${printed}` };
  };
}

/** The pictures a screenshot command may leave: this many, each of this size at most. */
const SHOT = /^[\w.-]+\.(?:png|jpe?g|webp)$/i;
const MAX_SHOTS = 12;
const MAX_SHOT_BYTES = 8 * 1024 * 1024;
const SHOTS_TIMEOUT_MS = 10 * 60 * 1000;

/** The pictures of a folder, by name; a link is not followed: the code of the branch wrote them. */
function picturesIn(dir: string): string[] {
  const names = fs
    .readdirSync(dir)
    .filter((name) => SHOT.test(name))
    .sort((a, b) => a.localeCompare(b, 'en'));
  const real = names
    .map((name) => path.join(dir, name))
    .filter((file) => {
      const stat = fs.lstatSync(file);
      return stat.isFile() && stat.size <= MAX_SHOT_BYTES;
    });
  return real.slice(0, MAX_SHOTS);
}

/** The folder's screenshot command, run in the worktree with a new folder of the round for its pictures. A command that fails only leaves the reviewers without them. */
export function createShots(deps: RunDeps & { dirOf: (projectId: string, jobId: string) => string }): EngineDeps['takeShots'] {
  return async (job, opts) => {
    const command = (folderOf(deps.store.settings(job.projectId), job.folder).screenshotCommand ?? '').trim();
    if (command === '') return null;
    const worktree = worktreeOf(job);
    const dir = path.join(deps.dirOf(job.projectId, job.id), `round-${job.round}`, 'shots');
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    const { launch, env } = await deps.launchFor(job.projectId, worktree);
    const result = await runOwnOutput(deps.io.runShell, { cwd: worktree, env: { ...env, AXIBOARD_SHOTS_DIR: dir }, timeoutMs: SHOTS_TIMEOUT_MS, launch, ...opts }, command);
    if (result.code === 0 && result.started) return { files: picturesIn(dir) };
    const how = result.timedOut ? 'did not end in time' : `failed with exit code ${result.code}`;
    return { files: [], error: `the screenshot command ${how}: ${tailOf(result.stdout + result.stderr)}` };
  };
}

/** The settings of the sandbox a builder runs in. */
export function createSandboxOf(io: Pick<FactoryIo, 'git' | 'home' | 'env'>, platform: NodeJS.Platform = process.platform): (worktree: string) => Promise<string> {
  const layoutOf = createGitLayoutOf(io);
  return async (worktree) => {
    if (platform === 'win32') throw new Error('Claude Code has no sandbox on Windows. Turn off "Sandbox the builder" in the factory settings, then retry.');
    return sandboxSettings({ layout: await layoutOf(worktree), home: io.home, tmp: realpath(os.tmpdir()), agentSocket: io.env.SSH_AUTH_SOCK });
  };
}

/** Where `claude` is, or null: the app's PATH, then the folders a user's own install goes to. */
export function createClaudeFinder(io: Pick<FactoryIo, 'findBinary' | 'env' | 'home'>): () => string | null {
  return () => {
    const dirs = [io.env.PATH ?? '', ...HOME_BINS.map((bin) => path.join(io.home, bin))];
    const pathEnv = dirs.filter((dir) => dir !== '').join(path.delimiter);
    return CLAUDE_NAMES.map((name) => io.findBinary(name, { pathEnv })).find((found) => found !== null) ?? null;
  };
}

/** The `bin` folder of each node version nvm has installed (a codex put there by `npm i -g`); none when nvm is not there. */
function nvmBins(home: string, readDir: (dir: string) => string[]): string[] {
  const versions = path.join(home, '.nvm', 'versions', 'node');
  try {
    return readDir(versions).map((version) => path.join(versions, version, 'bin'));
  } catch {
    return [];
  }
}

/** Where `codex` is, or null: the app's PATH, then the folders a user's own install goes to. */
export function createCodexFinder(io: Pick<FactoryIo, 'findBinary' | 'env' | 'home'>, readDir: (dir: string) => string[] = (dir) => fs.readdirSync(dir)): () => string | null {
  return () => {
    const own = HOME_BINS.map((bin) => path.join(io.home, bin));
    const dirs = [io.env.PATH ?? '', ...own, ...CODEX_SYSTEM_BINS, ...nvmBins(io.home, readDir)];
    const pathEnv = dirs.filter((dir) => dir !== '').join(path.delimiter);
    return CODEX_NAMES.map((name) => io.findBinary(name, { pathEnv })).find((found) => found !== null) ?? null;
  };
}

/** The signing key of a repository when it is a file (`~/` is the home folder); '' for a key written in the configuration or kept by an agent. */
function signingKeyFile(configured: string, home: string): string {
  const key = configured.startsWith('~/') ? path.join(home, configured.slice(2)) : configured;
  return path.isAbsolute(key) ? key : '';
}

/**
 * Where the git data of a builder's worktree is: the repository's git folder, the worktree's own, and the signing key a commit
 * needs. Null when the folder is not a git worktree.
 */
export function createGitLayoutOf(io: Pick<FactoryIo, 'git' | 'home'>): (worktree: string) => Promise<GitLayout | null> {
  return async (worktree) => {
    const dirs = await io.git(['rev-parse', '--path-format=absolute', '--git-common-dir', '--git-dir'], worktree);
    const [commonDir, gitDir] = dirs.stdout.split('\n').map((line) => line.trim());
    if (dirs.code !== 0 || !commonDir || !gitDir) return null;
    const key = await io.git(['config', '--get', 'user.signingkey'], worktree);
    return { commonDir, gitDir, signingKey: key.code === 0 ? signingKeyFile(key.stdout.trim(), io.home) : '' };
  };
}

/**
 * The variables of the project that a Codex run's commands get, besides the core of the environment: what the run's environment
 * has that a session's terminal does not (the project's own variables and env files), without tokens.
 */
export function createCodexEnvOf(deps: Pick<LaunchDeps, 'cleanPtyEnv' | 'isTokenVar'>): (env: NodeJS.ProcessEnv) => Record<string, string> {
  return (env) => {
    const own = Object.entries(env).filter((entry): entry is [string, string] => typeof entry[1] === 'string');
    return Object.fromEntries(own.filter(([name, value]) => deps.cleanPtyEnv[name] !== value && !name.startsWith('CLAUDE_') && !deps.isTokenVar(name)));
  };
}

/** Writes a file, making its folder (the schema of a Codex stage). */
export function writeFile(file: string, text: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

/** The text of a file, or null when it cannot be read. */
export function readFile(file: string): string | null {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

/** Where a path really is, the path itself when it cannot be told. */
export function realpath(file: string): string {
  try {
    return fs.realpathSync(file);
  } catch {
    return file;
  }
}

/** Adds text to a stage's live log, making its folder; a log that cannot be written is not a reason to stop the stage. */
export function appendLog(file: string, text: string): void {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(file, text);
  } catch {
    // The log only lets a person watch the run.
  }
}
