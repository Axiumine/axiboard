// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How much of a ChatGPT plan is used, asked of the Codex of the user: its app-server (`codex app-server`) is started in the
// user's shell, as a session is, with a message of JSON a line on stdin and stdout. It is asked one thing,
// `account/rateLimits/read`, under the name of Axiboard, and ended. Codex asks OpenAI with its own sign-in, which is not read
// here. https://learn.chatgpt.com/docs/app-server.md
//
// The answer is given in the shape the rest of the app reads a Codex usage in (codex-auth.ts, factory/codex-quota.ts,
// overview/plan-quota.ts). Why there is none is always said in words of ours: those of Codex may name the account.

import { spawn as spawnProcess, type ChildProcess, type ChildProcessByStdio, type SpawnOptions } from 'node:child_process';
import os from 'node:os';
import { createInterface } from 'node:readline';
import type { Readable, Writable } from 'node:stream';
import { fieldsOf } from '../common/unknown-values';
import { endTree } from './kill-tree';
import { programOf } from './reasoning/cli-question';
import { isPosixShell, quoteArgvForShell, shellArgs } from './shell-profiles';
import { messageOfLine, NoUsage, type UsageSource } from './usage-source';

interface CodexWindow {
  used_percent: number;
  limit_window_seconds: number | null;
  /** Seconds since 1970. */
  reset_at: number | null;
}

interface CodexLimit {
  limit_reached: boolean;
  primary_window: CodexWindow | null;
  secondary_window: CodexWindow | null;
}

export interface CodexLimits {
  rate_limit: CodexLimit;
  /** Those a model or a feature has of its own. */
  additional_rate_limits: { limit_name: string | null; metered_feature: string; rate_limit: CodexLimit }[];
  plan_type?: unknown;
  credits?: { balance: unknown; unlimited: unknown; has_credits: unknown };
  rate_limit_reset_credits?: { available_count: unknown };
}

type AppServer = ChildProcessByStdio<Writable, Readable, null>;

interface StartDeps {
  spawn: (command: string, args: string[], options: SpawnOptions) => ChildProcess;
  platform: NodeJS.Platform;
  /** Where it starts. */
  home: string;
}

interface AppServerDeps extends Partial<StartDeps> {
  timeoutMs?: number;
}

const WITHIN_MS = 10_000;
const KILL_AFTER_MS = 2000;
const HELLO = 1;
const QUESTION = 2;

/** Another name, which a session of Codex gives to what it starts, would win over the one that is told. */
const NAME = { CODEX_INTERNAL_ORIGINATOR_OVERRIDE: 'axiboard' };

const NO_ANSWER = 'Codex did not say how much of your plan is used. Check that it is installed and up to date.';
const LATE = 'Codex did not answer in time.';
const NO_LIMITS = 'Codex gave no limits for this sign-in.';

const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

function whyNot(error: unknown): string {
  const { code, message } = fieldsOf(error);
  const said = String(message);
  if (said.includes('authentication required')) return 'Codex is not signed in with a ChatGPT plan, so there is no usage to read.';
  if (code === -32_601 || said.includes('unknown variant')) return 'Update Codex to see the usage of your plan.';
  return 'Codex could not read the usage of your plan.';
}

/** The handshake, then the question: what it answers to that, or why it does not. */
function ask(server: AppServer, version: string): Promise<unknown> {
  const send = (message: object): void => {
    server.stdin.write(`${JSON.stringify(message)}\n`);
  };
  return new Promise((resolve, reject) => {
    const fail = (): void => {
      reject(new NoUsage(NO_ANSWER));
    };
    server.stdin.on('error', () => {}); // it may end before it has read it all
    server.on('error', fail);
    server.on('close', fail);
    createInterface({ input: server.stdout }).on('line', (line) => {
      const { id, result, error } = messageOfLine(line) ?? {};
      if (id !== HELLO && id !== QUESTION) return;
      if (error !== undefined) reject(new NoUsage(whyNot(error)));
      else if (id === QUESTION) resolve(result);
      else {
        send({ method: 'initialized', params: {} });
        send({ id: QUESTION, method: 'account/rateLimits/read' });
      }
    });
    send({ id: HELLO, method: 'initialize', params: { clientInfo: { name: 'axiboard', title: 'Axiboard', version } } });
  });
}

function windowOf(value: unknown): CodexWindow | null {
  const { usedPercent, windowDurationMins: minutes, resetsAt } = fieldsOf(value);
  if (!isNumber(usedPercent)) return null;
  return { used_percent: usedPercent, limit_window_seconds: isNumber(minutes) ? minutes * 60 : null, reset_at: isNumber(resetsAt) ? resetsAt : null };
}

function limitOf(value: unknown): CodexLimit {
  const { primary, secondary, rateLimitReachedType: reached } = fieldsOf(value);
  return { limit_reached: typeof reached === 'string', primary_window: windowOf(primary), secondary_window: windowOf(secondary) };
}

const saysSomething = ({ limit_reached: isReached, primary_window: primary, secondary_window: secondary }: CodexLimit): boolean => isReached || primary !== null || secondary !== null;
const isAnswer = ({ rate_limit: main, additional_rate_limits: others }: CodexLimits): boolean => [main, ...others.map((one) => one.rate_limit)].some(saysSomething);

/** The limits in an answer, each row looked at; an answer with none is no reading. */
function limitsIn(result: unknown): CodexLimits {
  const { rateLimits, rateLimitsByLimitId: byId, rateLimitResetCredits: resets } = fieldsOf(result);
  const { limitId, planType, credits } = fieldsOf(rateLimits);
  const own = typeof limitId === 'string' ? limitId : 'codex';
  const others = Object.entries(fieldsOf(byId)).filter(([id]) => id !== own);
  const usage: CodexLimits = {
    rate_limit: limitOf(rateLimits),
    additional_rate_limits: others.map(([id, limit]) => {
      const { limitName } = fieldsOf(limit);
      return { limit_name: typeof limitName === 'string' ? limitName : null, metered_feature: id, rate_limit: limitOf(limit) };
    }),
  };
  if (!isAnswer(usage)) throw new NoUsage(NO_LIMITS);
  if (planType) usage.plan_type = planType;
  if (credits) {
    const { balance, unlimited, hasCredits } = fieldsOf(credits);
    usage.credits = { balance, unlimited, has_credits: hasCredits };
  }
  if (resets) usage.rate_limit_reset_credits = { available_count: fieldsOf(resets).availableCount };
  return usage;
}

async function within<T>(answer: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new NoUsage(LATE));
    }, ms);
  });
  try {
    return await Promise.race([answer, late]);
  } finally {
    clearTimeout(timer);
  }
}

const isPiped = (child: ChildProcess): child is AppServer => !!child.stdin && !!child.stdout;

function start({ launch, env }: Pick<UsageSource, 'launch' | 'env'>, { spawn, platform, home }: StartDeps): AppServer {
  const { shell, extraArgs } = launch();
  const { binary, args } = programOf('codex', ['app-server'], { env: NAME }, platform);
  const command = `${isPosixShell(shell) ? 'exec ' : ''}${quoteArgvForShell(shell, [binary, ...args])}`;
  let server: ChildProcess;
  try {
    server = spawn(shell, shellArgs(shell, command, extraArgs), { cwd: home, env: { ...env, ...NAME }, stdio: ['pipe', 'pipe', 'ignore'], detached: platform !== 'win32', windowsHide: true });
  } catch {
    throw new NoUsage(NO_ANSWER);
  }
  // With too many files open it has no pipes, and says why in an error that somebody must hear.
  server.on('error', () => {});
  if (!isPiped(server)) throw new NoUsage(NO_ANSWER);
  return server;
}

/** How much of the plan is used; it rejects with why that cannot be said, in words for the user. */
export async function readCodexUsage({ launch, env, version, onKill }: UsageSource, { spawn = spawnProcess, platform = process.platform, home = os.homedir(), timeoutMs = WITHIN_MS }: AppServerDeps = {}): Promise<CodexLimits> {
  const server = start({ launch, env }, { spawn, platform, home });
  const life: { hasEnded: boolean; ending: { cancel: () => void } | null } = { hasEnded: false, ending: null };
  server.once('close', () => {
    life.hasEnded = true;
    life.ending?.cancel();
  });
  const end = (): void => {
    server.stdin.end();
    // The whole tree: Codex is not the shell.
    if (!life.hasEnded) life.ending ??= endTree(server, { platform, spawn, graceMs: KILL_AFTER_MS, settleMs: 0, onGiveUp: () => {} });
  };
  onKill(end);
  try {
    return limitsIn(await within(ask(server, version), timeoutMs));
  } finally {
    end();
  }
}

/** The usage without the windows that started again since it was read: what it says of them is over. null when none is left. */
export function codexStillOpen(usage: CodexLimits, now: number): CodexLimits | null {
  const isOver = (window: CodexWindow | null): boolean => window !== null && window.reset_at !== null && window.reset_at * 1000 <= now;
  const open = (limit: CodexLimit): CodexLimit => {
    const { primary_window: primary, secondary_window: secondary } = limit;
    if (!isOver(primary) && !isOver(secondary)) return limit;
    // What was reached may be what started again; a window that is full still says so by itself.
    return { limit_reached: false, primary_window: isOver(primary) ? null : primary, secondary_window: isOver(secondary) ? null : secondary };
  };
  const main = open(usage.rate_limit);
  const others = usage.additional_rate_limits.map((one) => ({ ...one, rate_limit: open(one.rate_limit) }));
  if (main === usage.rate_limit && others.every((one, index) => one.rate_limit === usage.additional_rate_limits[index]?.rate_limit)) return usage;
  const left = { ...usage, rate_limit: main, additional_rate_limits: others };
  return isAnswer(left) ? left : null;
}
