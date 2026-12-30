// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// claude-auth.js — Read Claude Code OAuth credentials and fetch usage data
// macOS: Keychain (primary) → <folder>/.credentials.json (fallback)
// Linux/Windows: <folder>/.credentials.json only
//
// Each function takes the account's CLAUDE_CONFIG_DIR (claude-accounts.ts):
// null when it is unset (~/.claude), or the folder exactly as the variable
// holds it, since the Keychain entry is named after a hash of that text.
// Left out, it is the app's own variable. An access token is never renewed
// here: Claude Code does it when a session of that account runs, and doing it
// twice could sign the account out.

import childProcess from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { asText, formatResetTime, isRateLimited, type RateLimited } from './codex-auth';
import { fieldsOf, messageOf, isList } from '../common/unknown-values';

/** The OAuth block Claude Code stores under `claudeAiOauth`. */
export interface ClaudeOAuth {
  accessToken?: string;
  [key: string]: unknown;
}

interface ClaudeCredentials {
  claudeAiOauth?: ClaudeOAuth;
  [key: string]: unknown;
}

/** The body of the usage endpoint, as far as this module reads it. */
interface ApiUsage {
  limits?: unknown;
  [bucket: string]: unknown;
}

export interface MappedLimit {
  kind: string | null;
  label: string;
  model: string | null;
  percent: number;
  reset: string | null;
  severity: string;
}

type UsageResult = Record<string, unknown> & { limits?: MappedLimit[] };

/** CLAUDE_CONFIG_DIR of an account: null when unset. */
type ConfigDir = string | null;
const ownConfigDir = (): ConfigDir => process.env.CLAUDE_CONFIG_DIR || null;

export function getConfigDir(configDir: ConfigDir = ownConfigDir()): string {
  return configDir || path.join(os.homedir(), '.claude');
}

function getKeychainServiceName(configDir: ConfigDir): string {
  const suffix = '-credentials';
  if (configDir) {
    const hash = crypto.createHash('sha256').update(configDir).digest('hex').substring(0, 8);
    return `Claude Code${suffix}-${hash}`;
  }
  return `Claude Code${suffix}`;
}

// Apple's own tool, by its whole path, as keychain-tool.ts runs it.
const SECURITY = '/usr/bin/security';
// A locked Keychain shows an unlock dialog and `security` waits for the answer: it is given this long.
const KEYCHAIN_TIMEOUT_MS = 10_000;
// Reads of the Keychain wait for each other, so a locked one is asked once and not once for each usage fetch.
let keychainQueue: Promise<unknown> = Promise.resolve();
const keychainReads = new Map<string, Promise<ClaudeCredentials | null | undefined>>();
// security's exit code for an entry that is not there.
const KEYCHAIN_NOT_FOUND = 44;

/** One question to the Keychain; it never rejects. undefined: there is no such entry. null: it could not be read. */
function askKeychain(service: string): Promise<ClaudeCredentials | null | undefined> {
  return new Promise((resolve) => {
    const fail = (err: unknown): void => {
      console.error('[claude-auth] Keychain read error:', messageOf(err));
      resolve(fieldsOf(err).code === KEYCHAIN_NOT_FOUND ? undefined : null);
    };
    try {
      const user = process.env.USER || os.userInfo().username;
      // execFile (no shell) so $USER can't be interpolated into a command string
      childProcess.execFile(SECURITY, ['find-generic-password', '-a', user, '-w', '-s', service], { encoding: 'utf8', timeout: KEYCHAIN_TIMEOUT_MS, killSignal: 'SIGKILL' }, (err, stdout) => {
        if (err) {
          fail(err);
          return;
        }
        try {
          resolve(JSON.parse(stdout.trim()) as ClaudeCredentials);
        } catch (parseError) {
          fail(parseError);
        }
      });
    } catch (err) {
      fail(err);
    }
  });
}

function readEntry(configDir: ConfigDir): Promise<ClaudeCredentials | null | undefined> {
  if (process.platform !== 'darwin') return Promise.resolve(null);
  const service = getKeychainServiceName(configDir);
  const asked = keychainReads.get(service);
  if (asked) return asked;
  const read = keychainQueue.then(() => askKeychain(service)).finally(() => keychainReads.delete(service));
  keychainReads.set(service, read);
  keychainQueue = read;
  return read;
}

/**
 * The entry of a folder. Claude Code names it after the text of CLAUDE_CONFIG_DIR, and the same folder is written with a
 * final slash in one place and without it in another: where the text given has no entry, the other spelling is asked for.
 */
async function readFromKeychain(configDir: ConfigDir): Promise<ClaudeCredentials | null> {
  const found = await readEntry(configDir);
  if (found !== undefined || !configDir) return found ?? null;
  const other = configDir.endsWith('/') || configDir.endsWith('\\') ? configDir.slice(0, -1) : `${configDir}/`;
  return (await readEntry(other)) ?? null;
}

function readFromFile(configDir: ConfigDir): ClaudeCredentials | null {
  try {
    const credPath = path.join(getConfigDir(configDir), '.credentials.json');
    return JSON.parse(fs.readFileSync(credPath, 'utf8')) as ClaudeCredentials | null;
  } catch (err) {
    console.error('[claude-auth] Credentials file read error:', messageOf(err));
    return null;
  }
}

export async function getOAuthToken(configDir: ConfigDir = ownConfigDir()): Promise<ClaudeOAuth | null> {
  const creds = (await readFromKeychain(configDir)) || readFromFile(configDir);
  return creds?.claudeAiOauth || null;
}

function mapBucket(apiUsage: ApiUsage, apiKey: string, usageKey: string, usage: UsageResult): void {
  try {
    const u = fieldsOf(apiUsage[apiKey]);
    if (u.utilization === null || u.utilization === undefined) return;
    usage[usageKey] = Math.floor(Number(u.utilization));
    if (u.resets_at) usage[usageKey + 'Reset'] = formatResetTime(u.resets_at);
  } catch (err) {
    console.error('[claude-auth] Error mapping bucket', apiKey, messageOf(err));
  }
}

/** What the status bar calls a row of `limits`. */
function limitLabel(kind: unknown, model: string | null): string {
  if (kind === 'session') return 'Current session';
  if (kind === 'weekly_all') return 'Week (all models)';
  return model ? `Week (${model})` : 'Week';
}

/** A row of the API's `limits`, as it is listed. */
function limitRow(l: Record<string, unknown>): MappedLimit {
  const named = fieldsOf(fieldsOf(l.scope).model).display_name;
  const model = named ? asText(named) : null;
  return {
    kind: l.kind ? asText(l.kind) : null,
    label: limitLabel(l.kind, model),
    model,
    percent: Math.floor(Number(l.percent)),
    reset: l.resets_at ? formatResetTime(l.resets_at) : null,
    severity: asText(l.severity || 'normal'),
  };
}

/**
 * Map the API's `limits` array into a renderable list.
 *
 * The per-model top-level buckets this file used to read — seven_day_sonnet,
 * seven_day_opus, and a set of codenamed ones — now come back `null`. The live
 * data moved into `limits`, which is self-describing: each row carries its own
 * `kind`, `percent`, `resets_at`, and, for model-scoped windows, the model's
 * display name. Reading that means new models show up on their own instead of
 * needing a new key added here every time one ships.
 */
function mapLimits(apiUsage: ApiUsage, usage: UsageResult): void {
  const rows = (isList(apiUsage.limits) ? apiUsage.limits : []).map(fieldsOf);
  const out = rows.filter((l) => l.percent !== null && l.percent !== undefined).map(limitRow);
  if (out.length) usage.limits = out;
}

function transformUsageResponse(apiUsage: ApiUsage | null | undefined): UsageResult {
  if (!apiUsage) return {};
  const usage: UsageResult = {};
  // Legacy flat keys — kept because existing callers read usage.session /
  // usage.weekAll directly. five_hour and seven_day are still populated by the
  // API; the two model-specific ones are not, and are left in only so an older
  // response shape still maps.
  mapBucket(apiUsage, 'five_hour', 'session', usage);
  mapBucket(apiUsage, 'seven_day', 'weekAll', usage);
  mapBucket(apiUsage, 'seven_day_sonnet', 'weekSonnet', usage);
  mapBucket(apiUsage, 'seven_day_opus', 'weekOpus', usage);

  mapLimits(apiUsage, usage);

  // Backfill the legacy keys from `limits` if the flat buckets ever go null too,
  // so the status bar and any other flat-key reader keep working.
  for (const l of usage.limits || []) {
    if (l.kind === 'session' && usage.session === undefined) {
      usage.session = l.percent;
      if (l.reset) usage.sessionReset = l.reset;
    }
    if (l.kind === 'weekly_all' && usage.weekAll === undefined) {
      usage.weekAll = l.percent;
      if (l.reset) usage.weekAllReset = l.reset;
    }
  }
  return usage;
}

export async function fetchUsage(configDir?: ConfigDir): Promise<ApiUsage | RateLimited | null> {
  const oauth = await getOAuthToken(configDir);
  if (!oauth?.accessToken) return null;

  const res = await fetch('https://api.anthropic.com/api/oauth/usage', {
    headers: {
      Authorization: `Bearer ${oauth.accessToken}`,
      'Content-Type': 'application/json',
      'User-Agent': 'claude-code/2.1.74',
      'anthropic-beta': 'oauth-2025-04-20',
    },
    signal: AbortSignal.timeout(10000),
  });

  if (res.status === 429) {
    const retryAfter = parseInt(res.headers.get('retry-after') || '0', 10);
    return { _rateLimited: true, retryAfterSeconds: retryAfter };
  }

  if (!res.ok) {
    console.error('[claude-auth] Usage API error:', res.status, res.statusText);
    return null;
  }
  const body: unknown = await res.json();
  return body === null ? null : fieldsOf(body);
}

/** What the status bar shows of an answer of the usage endpoint (`fetchUsage`): the usage, or why there is none. */
export function transformUsageAnswer(raw: ApiUsage | RateLimited | null): UsageResult | RateLimited | { _error: true; message: string } {
  if (raw === null) {
    return { _error: true, message: 'Could not fetch usage (no token or API error)' };
  }
  if (isRateLimited(raw)) {
    return { _rateLimited: true, retryAfterSeconds: raw.retryAfterSeconds };
  }
  return transformUsageResponse(raw);
}

export async function fetchAndTransformUsage(configDir?: ConfigDir): Promise<UsageResult | RateLimited | { _error: true; message: string }> {
  try {
    return transformUsageAnswer(await fetchUsage(configDir));
  } catch (err) {
    return { _error: true, message: messageOf(err) };
  }
}
