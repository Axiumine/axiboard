// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The stats' and the usage's IPC handlers (app.ts), of the Claude accounts and of Codex. The stats and the usage are an
// account's (claude-accounts.ts): `account` is its id. Left out, it is the app's own, as it was before there were more.
// One that is not known, or whose folder is gone, has none: never another's, which the page would show under its name.

import { claudeUsage } from '../usage-cache';
import type { AppDeps } from './app-types';
import type { IpcMainLike } from './handler-types';

const GONE = { _error: true, message: 'The folder of this Claude account is not known, or no longer there.' };

const isGone = (ctx: AppDeps, account: unknown): boolean => account !== undefined && account !== null && !ctx.claudeAccounts.has(account);
const knownAccount = (ctx: AppDeps, account: unknown): string | null => (ctx.claudeAccounts.has(account) ? account : null);
const statsFileOf = (ctx: AppDeps, account: string | null): string => (account ? ctx.claudeAccounts.statsFile(account) : ctx.STATS_CACHE_PATH);

function readStats(ctx: AppDeps, account: unknown): unknown {
  const { DEFAULT_HARNESS, console, fs } = ctx;
  if (!ctx.harnessEnabled(DEFAULT_HARNESS) || isGone(ctx, account)) return null;
  const statsFile = statsFileOf(ctx, knownAccount(ctx, account));
  try {
    if (!fs.existsSync(statsFile)) return null;
    const raw = fs.readFileSync(statsFile, 'utf8');
    return JSON.parse(raw) as unknown;
  } catch (err) {
    console.error('Error reading stats cache:', err);
    return null;
  }
}

/** Runs `claude "/stats"` in a terminal of its own, which writes the stats' file. */
function statsCommand(ctx: AppDeps, configDir: string | null | undefined) {
  return () => {
    const { SETTING_DEFAULTS, claudeAccountPrefix, cleanPtyEnv, os, pty, resolveShell, runStatsCommand, shellArgs } = ctx;
    const globalSettings = ctx.getSetting('global') || {};
    const profile = resolveShell(globalSettings.shellProfile || SETTING_DEFAULTS.shellProfile);
    return runStatsCommand({
      spawn: (...args: [string, string[], unknown]) => pty.spawn(...args),
      shell: profile.path,
      args: shellArgs(profile.path, (configDir === undefined ? '' : claudeAccountPrefix(profile.path, configDir)) + 'claude "/stats"', profile.args || []),
      options: {
        name: 'xterm-256color',
        cols: 120,
        rows: 40,
        cwd: os.homedir(),
        env: {
          ...cleanPtyEnv,
          ...(configDir ? { CLAUDE_CONFIG_DIR: configDir } : {}),
          TERM: 'xterm-256color',
          COLORTERM: 'truecolor',
          TERM_PROGRAM: 'iTerm.app',
          TERM_PROGRAM_VERSION: '3.6.6',
          FORCE_COLOR: '3',
          ITERM_SESSION_ID: '1',
        },
      },
    });
  };
}

/** The stats and the usage of an account, read again. */
async function runRefresh(ctx: AppDeps, id: string | null): Promise<object> {
  const { fetchAndTransformUsage, log, refreshStatsCache } = ctx;
  const configDir = id ? ctx.claudeAccounts.configDir(id) : undefined;
  const usagePromise = fetchAndTransformUsage(configDir).catch(() => ({}));
  const result = await refreshStatsCache(statsFileOf(ctx, id), statsCommand(ctx, configDir));
  if (result.statsError) log.warn('Error refreshing stats:', result.statsError);
  const usage: unknown = await usagePromise;
  return { ...result, usage: usage || {} };
}

/** One refresh for an account at a time: who asks while it runs gets its answer. */
async function refreshStats(ctx: AppDeps, running: Map<string, Promise<unknown>>, account: unknown): Promise<unknown> {
  if (!ctx.harnessEnabled(ctx.DEFAULT_HARNESS)) return { stats: null, usage: {} };
  if (isGone(ctx, account)) return { stats: null, usage: GONE };
  const id = knownAccount(ctx, account);
  const current = running.get(id || '');
  if (current) return current;

  const refresh = runRefresh(ctx, id);
  running.set(id || '', refresh);
  try {
    return await refresh;
  } finally {
    running.delete(id || '');
  }
}

async function claudeUsageOf(ctx: AppDeps, account: unknown, force: unknown): Promise<unknown> {
  const { DEFAULT_HARNESS, log } = ctx;
  if (!ctx.harnessEnabled(DEFAULT_HARNESS)) return {};
  if (isGone(ctx, account)) return GONE;
  const id = knownAccount(ctx, account);
  try {
    const usage: unknown = await claudeUsage.transformed(id ? ctx.claudeAccounts.configDir(id) : undefined, force === true);
    return usage || {};
  } catch (err) {
    log.error('Error fetching usage:', err);
    return {};
  }
}

async function codexUsageOf(ctx: AppDeps): Promise<unknown> {
  const { codexAuth, log } = ctx;
  // Nothing is fetched for a CLI the user switched off, or one that was never
  // signed in — no request, no error surfaced.
  if (!ctx.harnessEnabled('codex')) return {};
  try {
    const usage: unknown = await codexAuth.fetchAndTransformUsage();
    return usage || {};
  } catch (err) {
    log.error('Error fetching codex usage:', err);
    return {};
  }
}

export function registerUsage(ipcMain: IpcMainLike, ctx: AppDeps): void {
  // --- IPC: get-stats ---
  ipcMain.handle('get-stats', (_event: unknown, account?: unknown) => readStats(ctx, account));

  const statsRefreshes = new Map<string, Promise<unknown>>(); // account → its refresh, while it runs
  ipcMain.handle('refresh-stats', (_event: unknown, account?: unknown) => refreshStats(ctx, statsRefreshes, account));

  // --- IPC: get-usage (lightweight, API-only, no PTY) ---
  // An account's answer is kept for a minute (usage-cache.ts), the factory's quota gate reads the same one: the status
  // bar asks at every change of session, and the API limits how often it may be asked.
  ipcMain.handle('get-usage', (_event: unknown, account?: unknown, force?: unknown) => claudeUsageOf(ctx, account, force));

  // --- IPC: get-codex-usage --- (same idea for the codex account)
  ipcMain.handle('get-codex-usage', () => codexUsageOf(ctx));
}
