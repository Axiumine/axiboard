// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// claude-trust.js — Remember that Claude Code may work in a project's attached folders.
//
// Axiboard passes every attached folder to `claude` as --add-dir. Claude Code
// asks "Adding a new directory … Is this a directory you created or one you
// trust?" for each one it does not trust, and that answer only lasts for the
// session, so the question came back with every new session. Claude keeps the
// lasting answer in its global config (~/.claude.json, or .claude.json in
// CLAUDE_CONFIG_DIR) as projects[<folder>].hasTrustDialogAccepted, the same
// record it writes when it is started in a folder and the user trusts it there.
//
// Which record counts, as Claude Code 2.1.326 reads it:
// - a folder inside a git repository is keyed by the repository's root;
// - otherwise by the folder itself (its real path);
// - a trusted parent also counts, but for a folder inside a repository the
//   search stops at the repository's root.
// Claude saves the file under a proper-lockfile lock (<file>.lock, a directory)
// and reads it again before every write, so a write made under the same lock,
// replacing the file atomically, is kept.
//
// The same record keeps the answer to "Allow external CLAUDE.md file imports?",
// for the folder a session starts in. Axiboard's sessions meet the question
// often: they read the CLAUDE.md of every attached folder
// (CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD, projects.js launchContext), and
// Claude counts an import there (`@AGENTS.md`) as outside the folder it started
// in. A session started by another gets its caller's answer
// (copyIncludesDecision), so it does not ask again in a worktree or another
// repository. Claude reads this answer from the record of the folder's
// repository (of its main checkout, for a worktree), else of the folder.

import childProcess from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { codeOf, fieldsIn, isObject, isRecord, messageOf } from '../common/unknown-values';

/** One project record of Claude Code's config, as far as this module reads it. */
export interface ProjectRecord {
  hasTrustDialogAccepted?: boolean;
  hasClaudeMdExternalIncludesApproved?: boolean;
  hasClaudeMdExternalIncludesWarningShown?: boolean;
  [field: string]: unknown;
}

/** The `projects` of Claude Code's global config (~/.claude.json): what a user's file holds there is not checked. */
type Projects = Record<string, unknown>;

interface Location {
  real: string;
  repoRoot: string | null;
  mainRoot: string | null;
}

export interface TrustOptions {
  file?: string;
}

/** What a write resolves: the records it added, or the error that stopped it. */
export type TrustResult = { ok: true; keys: string[] } | { error: string };

const LOCK_STALE_MS = 10000;
const LOCK_WAIT_MS = 100;
const LOCK_TRIES = 60;

// The shape Claude Code gives a project it has not seen before.
export const DEFAULT_PROJECT = Object.freeze({
  allowedTools: [],
  mcpContextUris: [],
  mcpServers: {},
  enabledMcpjsonServers: [],
  disabledMcpjsonServers: [],
  hasTrustDialogAccepted: false,
  hasClaudeMdExternalIncludesApproved: false,
  hasClaudeMdExternalIncludesWarningShown: false,
});

export function configPath(env: NodeJS.ProcessEnv = process.env): string {
  return env.CLAUDE_CONFIG_DIR ? path.join(env.CLAUDE_CONFIG_DIR, '.claude.json') : path.join(os.homedir(), '.claude.json');
}

/** A path as Claude Code writes it in projects: real, and with forward slashes on Windows. */
function configKey(p: string): string {
  return process.platform === 'win32' ? p.replace(/\\/g, '/') : p;
}

function realPath(p: string): string | null {
  try {
    return fs.realpathSync(path.resolve(p));
  } catch {
    return null;
  }
}

function runGit(cwd: string, args: string[]): Promise<string | null> {
  return new Promise((resolve) => {
    childProcess.execFile(
      // eslint-disable-next-line sonarjs/no-os-command-from-path -- the user's own Git, as everywhere in the app
      'git',
      ['-C', cwd, ...args],
      {
        timeout: 5000,
        env: { ...process.env, LC_ALL: 'C', GIT_OPTIONAL_LOCKS: '0' },
        windowsHide: true,
      },
      (err, stdout) => resolve(err ? null : stdout),
    );
  });
}

/**
 * Where a folder sits: its real path and, inside a git repository, the
 * repository's root and, for a linked worktree, the main checkout's root.
 */
async function locate(folder: string): Promise<Location | null> {
  const real = realPath(folder);
  if (!real) return null;
  const out = await runGit(real, ['rev-parse', '--show-toplevel', '--git-common-dir']);
  if (!out) return { real, repoRoot: null, mainRoot: null };
  const [top, common] = out.split(/\r?\n/);
  const repoRoot = top ? realPath(top) : null;
  let mainRoot: string | null = null;
  if (common) {
    const commonDir = path.resolve(real, common);
    if (path.basename(commonDir) === '.git') mainRoot = realPath(path.dirname(commonDir));
  }
  return { real, repoRoot, mainRoot: mainRoot && mainRoot !== repoRoot ? mainRoot : null };
}

/**
 * The records to write for a folder: the repository's root (or the folder
 * itself outside a repository), plus the main checkout of a linked worktree,
 * which Claude treats as the same repository. A record too many is harmless.
 */
export async function trustKeysFor(folder: string): Promise<string[]> {
  const where = await locate(folder);
  if (!where) return [];
  const keys = [where.repoRoot || where.real];
  if (where.mainRoot) keys.push(where.mainRoot);
  return [...new Set(keys)].map(configKey);
}

/** The record Claude Code keeps a folder's own settings in, or null for a folder that is gone. */
async function projectKeyFor(folder: string): Promise<string | null> {
  const where = await locate(folder);
  return where ? configKey(where.mainRoot || where.repoRoot || where.real) : null;
}

/** Claude never keeps a record for the home folder or the disk's root. */
function keepsRecord(key: string): boolean {
  return key !== configKey(realPath(os.homedir()) || '') && key !== path.parse(key).root && key !== '/';
}

/** What Claude Code's global config holds, whatever that is. */
function readConfig(file: string = configPath()): unknown {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function accepted(config: unknown, key: string): boolean {
  return fieldsIn(fieldsIn(fieldsIn(config).projects)[key]).hasTrustDialogAccepted === true;
}

/** Whether Claude Code already trusts a folder, read the way it reads it. */
export async function isTrusted(folder: string, config: unknown): Promise<boolean> {
  const where = await locate(folder);
  if (!where) return true; // A folder that is gone gets no question either way.
  const keys = [where.repoRoot || where.real, where.mainRoot].filter((key): key is string => Boolean(key)).map(configKey);
  if (keys.some((key) => accepted(config, key))) return true;
  // A trusted parent counts, up to the repository's root inside a repository.
  const stop = where.repoRoot;
  let dir = where.real;
  for (;;) {
    if (accepted(config, configKey(dir))) return true;
    if (stop && dir === stop) return false;
    const parent = path.dirname(dir);
    if (parent === dir) return false;
    dir = parent;
  }
}

/** The attached folders Claude Code would ask about. Never throws: an unreadable config asks about none. */
export async function untrustedFolders(folders: Array<string | null | undefined> | null | undefined, { file = configPath() }: TrustOptions = {}): Promise<string[]> {
  let config: unknown;
  try {
    config = readConfig(file);
  } catch {
    return [];
  }
  const list = [...new Set((folders || []).filter((f): f is string => Boolean(f)))];
  const checks = await Promise.all(list.map((folder) => isTrusted(folder, config)));
  return list.filter((_, i) => !checks[i]);
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Makes the lock: false when it is held already. Any other failure is thrown. */
function made(lock: string): boolean {
  try {
    fs.mkdirSync(lock);
    return true;
  } catch (err) {
    if (codeOf(err) !== 'EEXIST') throw err;
    return false;
  }
}

/** Removes the lock; one that cannot be removed is left. */
function removeLock(lock: string): void {
  try {
    fs.rmdirSync(lock);
  } catch {
    // Still there: it turns stale, and a later try removes it.
  }
}

/** Whether a held lock is not waited for: gone by now, or left behind by a program that died (then it is removed). */
function freed(lock: string): boolean {
  let stale: boolean;
  try {
    stale = Date.now() - fs.statSync(lock).mtimeMs > LOCK_STALE_MS;
  } catch {
    return true;
  }
  if (stale) removeLock(lock);
  return stale;
}

/** Take the lock Claude Code takes on its config (proper-lockfile: a directory next to it). */
async function withLock<T>(file: string, fn: () => T | Promise<T>): Promise<T> {
  const lock = `${file}.lock`;
  // Waited for here: a free lock is taken and `fn` run with nothing awaited in between.
  let attempt = 0;
  while (!made(lock)) {
    attempt++;
    if (freed(lock)) continue;
    if (attempt > LOCK_TRIES) throw new Error("Claude Code's config is locked");
    await sleep(LOCK_WAIT_MS);
  }
  try {
    return await fn();
  } finally {
    removeLock(lock);
  }
}

/**
 * Change the records of Claude Code's config under its lock: `change(projects)`
 * changes them in place and returns the keys it wrote. Resolves { ok, keys };
 * throws, and never writes, for a config it cannot read.
 */
async function changeProjects(file: string, change: (projects: Projects) => string[]): Promise<{ ok: true; keys: string[] }> {
  const target = realPath(file);
  if (!target) throw new Error(`${file} does not exist`);
  return withLock(target, () => {
    const config = readConfig(target);
    if (!isRecord(config)) throw new Error('Unexpected config format');
    const projects: Projects = isObject(config.projects) ? config.projects : {};
    const keys = change(projects);
    if (!keys.length) return { ok: true, keys };
    config.projects = projects;
    const mode = fs.statSync(target).mode & 0o777;
    const tmp = `${target}.axiboard-${process.pid}-${Date.now()}.tmp`;
    try {
      fs.writeFileSync(tmp, JSON.stringify(config, null, 2), { mode });
      fs.renameSync(tmp, target);
    } catch (err) {
      // A full disk or a refused rename must not leave a copy of the whole config in the home folder.
      try {
        fs.rmSync(tmp, { force: true });
      } catch {
        /* the write's own error is the one to report */
      }
      throw err;
    }
    return { ok: true, keys };
  });
}

/** A record as Claude Code would have it: the one there, or the shape of a new one. */
function recordOf(projects: Projects, key: string): ProjectRecord {
  const record = projects[key];
  return isObject(record) ? record : DEFAULT_PROJECT;
}

/** Marks these records trusted, those Claude keeps one for. Resolves with the ones it added. */
async function accept(found: string[], file: string): Promise<{ ok: true; keys: string[] }> {
  const keys = new Set(found.filter(keepsRecord));
  if (!keys.size) return { ok: true, keys: [] };
  return changeProjects(file, (projects) => {
    const added: string[] = [];
    for (const key of keys) {
      if (accepted({ projects }, key)) continue;
      projects[key] = { ...recordOf(projects, key), hasTrustDialogAccepted: true };
      added.push(key);
    }
    return added;
  });
}

/**
 * Record that Claude Code may work in these folders, as if it had been started
 * in each one and the user had trusted it there. Resolves { ok, keys } with the
 * records it added, or { error }. Never writes a config it cannot read.
 */
export async function recordTrust(folders: Array<string | null | undefined> | null | undefined, { file = configPath() }: TrustOptions = {}): Promise<TrustResult> {
  try {
    const keys: string[] = [];
    for (const folder of [...new Set((folders || []).filter((f): f is string => Boolean(f)))]) {
      keys.push(...(await trustKeysFor(folder)));
    }
    return await accept(keys, file);
  } catch (err) {
    return { error: messageOf(err) };
  }
}

/** For each folder whose record is its own, or that of a repository which is one of the folders too: that record. */
async function ownKeys(folders: string[]): Promise<string[]> {
  const located = await Promise.all(folders.map(locate));
  const attached = new Set(located.map((where) => where?.real));
  return located.flatMap((where) => {
    const root = where && (where.repoRoot || where.real);
    return root && attached.has(root) ? [configKey(root)] : [];
  });
}

/**
 * Record again that Claude Code may work in these attached folders. It keys its
 * answer by the repository's root, so a folder that got a repository of its own
 * (git init) is new to it. A repository above the folders gets no record: it was
 * never attached. Resolves as recordTrust does.
 */
export async function renewTrust(folders: string[], { file = configPath() }: TrustOptions = {}): Promise<TrustResult> {
  try {
    return await accept(await ownKeys(folders), file);
  } catch (err) {
    return { error: messageOf(err) };
  }
}

/** The answer a record keeps to "Allow external CLAUDE.md file imports?": true, false, or null when it was never asked. */
function includesAnswer(record: unknown): boolean | null {
  const fields = fieldsIn(record);
  if (fields.hasClaudeMdExternalIncludesApproved === true) return true;
  if (fields.hasClaudeMdExternalIncludesWarningShown === true) return false;
  return null;
}

/** Whether any record of the config at `file` answers that question, or why it cannot be told. */
function includesAsked(file: string): { answered: boolean } | { error: string } {
  const existing = realPath(file);
  if (!existing) return { error: `${file} does not exist` };
  const config = readConfig(existing);
  if (!isRecord(config)) return { error: 'Unexpected config format' };
  const records = isObject(config.projects) ? Object.values(config.projects) : [];
  return { answered: records.some((record) => includesAnswer(record) !== null) };
}

/** Writes the answer of `source` in the record of `target`, unless there is none or `target` has its own. */
function carryAnswer(projects: Projects, source: string, target: string): string[] {
  const answer = includesAnswer(projects[source]);
  if (answer === null || includesAnswer(projects[target]) !== null) return [];
  projects[target] = {
    ...recordOf(projects, target),
    hasClaudeMdExternalIncludesApproved: answer,
    hasClaudeMdExternalIncludesWarningShown: true,
  };
  return [target];
}

/**
 * Give the folder `to` the answer to "Allow external CLAUDE.md file imports?"
 * that Claude Code keeps for the folder `from`, when `from` has one and `to`
 * has none yet: a "No" too, and never over an answer of its own. Resolves
 * { ok, keys } with the record it wrote, or { error }. Never writes a config it
 * cannot read.
 */
export async function copyIncludesDecision(from: string, to: string, { file = configPath() }: TrustOptions = {}): Promise<TrustResult> {
  try {
    // The config first: locating the folders runs git, which a start waits for,
    // and without an answer in any record there is nothing to carry.
    const asked = includesAsked(file);
    if ('error' in asked) return asked;
    if (!asked.answered) return { ok: true, keys: [] };
    const [source, target] = await Promise.all([projectKeyFor(from), projectKeyFor(to)]);
    if (!source || !target || source === target || !keepsRecord(target)) return { ok: true, keys: [] };
    return await changeProjects(file, (projects) => carryAnswer(projects, source, target));
  } catch (err) {
    return { error: messageOf(err) };
  }
}
