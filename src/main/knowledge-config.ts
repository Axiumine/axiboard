// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// codebase-memory-mcp itself, as the Node Knowledge tab and the app's settings handle it (knowledge.ts): its
// settings, the Lens, its installer for the agents, and getting the program.

import childProcess from 'node:child_process';
import path from 'node:path';
import { fieldsIn, messageIn } from '../common/unknown-values';
import { deps, memory } from './knowledge-state';
import { GLOBAL_KEY, globalSettings, settingsFor } from './knowledge-settings';
import { requireFolder } from './knowledge-folders';
import { binaryStatus } from './knowledge-status';
import { textOf } from './knowledge-text';
import type { CbmFound, Dict, InstallResult } from './knowledge-types';

// CBM's runtime settings the app shows (`config list/set`), with what each takes.
export const CONFIG_KEYS: Partial<Record<string, string | string[]>> = {
  auto_index: 'bool',
  auto_index_limit: 'count',
  auto_watch: 'bool',
  watch_non_git: 'bool',
  ignore_worktrees: 'bool',
  doc_candidates: ['auto', 'true', 'false'],
  index_max_files: 'limit',
  index_max_source_mb: 'limit',
  index_max_rss_mb: 'limit',
  index_max_duration_seconds: 'limit',
  ui_enabled: 'bool',
  ui_port: 'port',
};
// CBM reads a count into a C int (strtol, then a cast): more than this would wrap.
const CBM_INT_MAX = 2147483647;
// CBM settings the app changes once, the first time it finds CBM, and only
// from CBM's own default: after that the value is the user's.
export const CONFIG_DEFAULTS: Record<string, { from: string; to: string }> = {
  // A repository an agent opens a session in is indexed if it has no graph yet…
  auto_index: { from: 'false', to: 'true' },
  // …however big it is.
  auto_index_limit: { from: '50000', to: String(CBM_INT_MAX) },
};
const CONFIG_DEFAULTS_KEY = 'knowledge-config-defaults';
export const LENS_WORKSPACES = new Set<unknown>(['explore', 'galaxy', 'architecture', 'adr', 'coverage', 'system']);
const LENS_PROBE_MS = 1500;

export function defaultRunConfig(bin: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    childProcess.execFile(bin, args, { encoding: 'utf8', timeout: 15000 }, (err, stdout, stderr) => {
      // `config list` prints the list and still exits 1 on some builds: the text is what counts.
      if (stdout && stdout.trim()) resolve(stdout);
      else if (err) reject(new Error((stderr || err.message).trim()));
      else resolve('');
    });
  });
}

export function defaultRunInstall(bin: string, args: string[]): Promise<InstallResult> {
  return new Promise((resolve) => {
    childProcess.execFile(bin, args, { encoding: 'utf8', timeout: 5 * 60 * 1000, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
      const errors = stderr ? `\n${stderr}` : '';
      resolve({ ok: !err, output: `${stdout || ''}${errors}`.trim(), error: err ? textOf(err.message.split('\n')[0]) : null });
    });
  });
}

export function parseConfigList(text: unknown): Partial<Record<string, string>> {
  const values: Partial<Record<string, string>> = {};
  for (const line of String(text).split('\n')) {
    const m = /^\s*([a-z_][a-z0-9_-]*)\s*=([\s\S]*)$/i.exec(line);
    if (m) values[textOf(m[1])] = textOf(m[2]).trim();
  }
  return values;
}

function boolValue(key: string, v: string): string {
  if (v !== 'true' && v !== 'false') throw new Error(`${key} takes true or false`);
  return v;
}

function portValue(v: string): string {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1024 || n > 65535) throw new Error('The port must be between 1024 and 65535');
  return String(n);
}

function numberValue(key: string, kind: string, v: string): string {
  if (kind === 'limit' && v === 'off') return v;
  const n = Number(v);
  const orOff = kind === 'limit' ? ' or off' : '';
  if (!Number.isInteger(n) || n < 1) throw new Error(`${key} takes a whole number${orOff}`);
  // A count past CBM's int would wrap (4294967296 reads as 0): the largest it takes instead.
  if (kind === 'count') return String(Math.min(n, CBM_INT_MAX));
  return String(n);
}

function oneOf(key: string, allowed: string[], v: string): string {
  if (!allowed.includes(v)) throw new Error(`${key} takes ${allowed.join(', ')}`);
  return v;
}

function cleanConfigValue(key: string, value: unknown): string {
  const kind = CONFIG_KEYS[key];
  if (!kind) throw new Error(`Unknown setting: ${textOf(key).slice(0, 60)}`);
  const v = String(value).trim();
  if (Array.isArray(kind)) return oneOf(key, kind, v);
  if (kind === 'bool') return boolValue(key, v);
  if (kind === 'port') return portValue(v);
  if (kind === 'count' || kind === 'limit') return numberValue(key, kind, v);
  throw new Error(`Unknown setting: ${key}`);
}

function requireBinary(): CbmFound {
  const found = deps.client.refresh();
  if (!found) {
    const err: Error & { code?: string } = new Error('codebase-memory-mcp is not installed');
    err.code = 'cbm-missing';
    throw err;
  }
  return found;
}

export async function getConfig() {
  const found = requireBinary();
  const all = parseConfigList(await deps.runConfig(found.path, ['config', 'list']));
  const values: Partial<Record<string, string>> = {};
  for (const key of Object.keys(CONFIG_KEYS)) if (key in all) values[key] = all[key];
  return { ok: true, values, keys: CONFIG_KEYS };
}

export async function setConfig(key: string, value: unknown) {
  const clean = cleanConfigValue(key, value);
  const found = requireBinary();
  await deps.runConfig(found.path, ['config', 'set', key, clean]);
  deps.emit('knowledge-changed', { projectId: null, reason: 'config' });
  return getConfig();
}

/** Sets one of the app's defaults in CBM; false when CBM would not take it. */
async function setDefault(bin: string, key: string, to: string): Promise<boolean> {
  try {
    await deps.runConfig(bin, ['config', 'set', key, to]);
    return true;
  } catch (err) {
    deps.log.warn?.('[knowledge] could not set', key, messageIn(err));
    return false;
  }
}

/** Each of `todo` still at CBM's own default takes the app's, and is marked done, as is one the user set; gives the keys changed. */
async function applyEach(bin: string, todo: [string, { from: string; to: string }][], done: Dict): Promise<string[]> {
  const current = parseConfigList(await deps.runConfig(bin, ['config', 'list']));
  const applied: string[] = [];
  for (const [key, { from, to }] of todo) {
    if (!(key in current)) continue; // a CBM that does not list it yet: next time
    if (current[key] === from) {
      if (!(await setDefault(bin, key, to))) continue;
      applied.push(key);
    }
    done[key] = true;
  }
  return applied;
}

/**
 * Apply CONFIG_DEFAULTS once: each key still at CBM's own default takes the
 * app's; a key the user set is left alone. Nothing runs once every key is
 * done, or while CBM is missing (the next start, or a download, tries again).
 */
export async function applyConfigDefaults(): Promise<{ ok: boolean; applied: string[] }> {
  const raw = deps.db.getSetting(CONFIG_DEFAULTS_KEY);
  const done: Dict = raw && typeof raw === 'object' ? { ...raw } : {};
  const todo = Object.entries(CONFIG_DEFAULTS).filter(([key]) => done[key] !== true);
  if (!todo.length) return { ok: true, applied: [] };
  const found = deps.client.refresh();
  if (!found || !found.ok) return { ok: false, applied: [] };
  const applied = await applyEach(found.path, todo, done);
  deps.db.setSetting(CONFIG_DEFAULTS_KEY, done);
  if (applied.length) deps.emit('knowledge-changed', { projectId: null, reason: 'config' });
  return { ok: true, applied };
}

async function probe(url: string): Promise<boolean> {
  try {
    const res = await deps.fetchImpl(url, { signal: AbortSignal.timeout(LENS_PROBE_MS) });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * The Lens (CBM's own web UI: the 3D graph, Galaxy, Architecture…) for a
 * folder: where it is and whether it answers. It listens on 127.0.0.1 only,
 * without a login.
 */
export async function lens(projectId: string, folderPath: string, workspace: unknown) {
  requireFolder(projectId, folderPath);
  const { values } = await getConfig();
  const port = Number(values.ui_port) || 9749;
  const base = `http://127.0.0.1:${port}/`;
  const enabled = values.ui_enabled === 'true';
  const reachable = enabled ? await probe(base) : false;
  const name = settingsFor(projectId).names[folderPath] || null;
  const ws = LENS_WORKSPACES.has(workspace) ? textOf(workspace) : 'galaxy';
  const url = name ? `${base}?project=${encodeURIComponent(name)}&workspace=${ws}` : base;
  return { ok: true, enabled, reachable, port, base, url, project: name, workspace: ws };
}

/**
 * CBM's own installer for the coding agents (MCP registration, skill, hooks,
 * graph agents in every client it finds): `install --dry-run` first lists what
 * it would change; then `install -y` does it.
 */
export async function installAgents({ dryRun = true }: { dryRun?: boolean } = {}) {
  const found = requireBinary();
  const result = await deps.runInstall(found.path, dryRun ? ['install', '--dry-run', '-n'] : ['install', '-y']);
  if (!dryRun) {
    memory.agentsCache = null;
    deps.emit('knowledge-changed', { projectId: null, reason: 'agents' });
  }
  return { ok: result.ok, dryRun, output: (result.output || '').slice(0, 200000), error: result.error || null };
}

// --- The binary ---

export function setGlobalSettings(patch: unknown) {
  const p = fieldsIn(patch);
  const next = { ...globalSettings() };
  if ('binaryPath' in p) {
    if (p.binaryPath == null || p.binaryPath === '') next.binaryPath = null;
    else if (typeof p.binaryPath === 'string' && path.isAbsolute(p.binaryPath)) next.binaryPath = p.binaryPath;
    else throw new Error('The program path must be absolute');
  }
  deps.db.setSetting(GLOBAL_KEY, next);
  memory.agentsCache = null;
  deps.client.reset();
  deps.emit('knowledge-changed', { projectId: null, reason: 'binary' });
  return { ok: true, settings: globalSettings() };
}

const downloadSaid = (): void => deps.emit('knowledge-changed', { projectId: null, reason: 'download' });
/** The step the download under way, or the one that failed, has reached. */
const downloadStep = (): string => memory.download?.step || 'download';

/** Download and install the pinned CBM (see cbm-locator.js). */
export async function downloadBinary() {
  if (memory.download && !memory.download.error && !memory.download.done) return { ok: true, already: true };
  memory.download = { step: 'download', error: null, done: false };
  downloadSaid();
  try {
    const installed = await deps.locator.downloadCbm({
      fetchImpl: deps.fetchImpl,
      onStep: (step) => {
        memory.download = { step, error: null, done: false };
        downloadSaid();
      },
    });
    memory.download = null;
    memory.agentsCache = null;
    deps.client.reset();
    deps.emit('knowledge-changed', { projectId: null, reason: 'binary' });
    applyConfigDefaults().catch((err: unknown) => deps.log.warn?.('[knowledge] could not apply the CBM defaults', messageIn(err)));
    return { ok: true, installed };
  } catch (err) {
    memory.download = { step: downloadStep(), error: messageIn(err), done: true };
    downloadSaid();
    throw err;
  }
}

/** The program and the session, for the app's settings (no project needed). */
export function binary() {
  return { ok: true, binary: binaryStatus(), client: deps.client.status(), settings: globalSettings() };
}

/** Try the session again (after repeated crashes, or a binary fixed by hand). */
export function restart() {
  memory.agentsCache = null;
  deps.client.reset();
  deps.emit('knowledge-changed', { projectId: null, reason: 'binary' });
  return { ok: true, client: deps.client.status() };
}
