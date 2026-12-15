// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// prompt-improver.js — rewrites the prompt a user is writing to a session's
// CLI, with that CLI (or the one chosen in Settings) run once and out of
// sight under the user's own sign-in (prompt-improver-runners.js).
//
// What the CLI receives is built by the shared model
// (shared's prompt-improver-model): the user's improver prompt, then a
// context block (the session's CLI, its last turns, the commands, skills and
// MCP servers it has) and the prompt. The run goes through the user's login
// shell, as open-terminal starts a session, with the project's local.sh
// files sourced first: a CLI's keys may live only there.
//
// One run per session at a time; `cancel` stops it. Nothing the run makes
// stays in the session lists (see the runners).

import fs from 'fs';
import os from 'os';
import path from 'path';
import cp from 'child_process';
import type { ChildProcess, SpawnOptions } from 'child_process';
import crypto from 'crypto';
import * as R from './prompt-improver-runners';
import type { RunSpec, Parsed } from './prompt-improver-runners';
import { shellArgs, quoteArgvForShell, envSourcePrefix, isPosixShell } from './shell-profiles';

/** The settings as the shared model normalizes them (only what is read here). */
interface ImproverSettings {
  enabled: boolean;
  context: string;
  recentTurns: number;
  template: string;
  models: Record<string, string>;
  timeoutSec: number;
}

/** What is used of the shared model (shared's prompt-improver-model). */
interface PromptImproverModel {
  MODES: string[];
  checkPrompt(prompt: unknown): { ok: boolean; error?: string };
  normalizeSettings(raw: unknown): ImproverSettings;
  engineFor(settings: ImproverSettings, runtime: unknown): string;
  buildImproverInput(input: {
    template: string; prompt: unknown; cli: unknown; version: unknown; project: unknown;
    mode: string; recent: Turn[]; entries: unknown;
  }): string;
  extractImproved(text: string | undefined): string;
}
const M = require('../../shared/src/prompt-improver-model') as PromptImproverModel;

/** One turn of the conversation, text only. */
export interface Turn {
  role: 'user' | 'assistant';
  text: string;
}

/** A viewer entry of a transcript, as far as it is read here. */
interface ViewerEntry {
  type?: string;
  isMeta?: boolean;
  isSidechain?: boolean;
  message?: { role?: string; content?: unknown };
}

/** How a session's command is started: its shell, the shell's extra arguments and the env files sourced first. */
interface Launch {
  shell?: string;
  extraArgs?: string[];
  envFiles?: string[];
  /** Sets the session's Claude account, after the files (shell-profiles.ts claudeAccountPrefix). */
  accountPrefix?: string;
}

/** One run through the shell. */
export interface ShellRun extends Omit<RunSpec, 'env'> {
  stdin?: string;
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  timeoutMs?: number;
  launch?: Launch | null;
  onKill?: (kill: () => void) => void;
}

export interface ShellResult {
  code: number;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  cancelled: boolean;
}

type Spawn = (command: string, args: string[], options: SpawnOptions) => ChildProcess;

/** What a session gives the improver (main's getContext). */
interface ImproverContext {
  runtime?: string;
  isPlainTerminal?: boolean;
  projectPath?: string;
  project?: unknown;
  version?: unknown;
  entries?: unknown;
  readEntries?: () => unknown;
  launch?: Launch | null;
  env?: Record<string, string>;
}

interface ImproverLog {
  warn?: (...args: unknown[]) => void;
  error?: (...args: unknown[]) => void;
}

interface PromptImproverDeps {
  getSettings: () => unknown;
  getContext: (sessionId: string, runtime: string | null) => ImproverContext | null | undefined | Promise<ImproverContext | null | undefined>;
  run?: (spec: ShellRun) => Promise<ShellResult>;
  newOpencodeId: () => string;
  hideSession?: (id: string) => void;
  tmpDir?: string;
  fsImpl?: Pick<typeof fs, 'readFileSync' | 'rmSync'>;
  now?: () => number;
  log?: ImproverLog;
}

export type ImproveResult =
  | { ok: true; text: string; engine: string; mode: string; ms: number }
  | { ok: false; error: string; cancelled?: boolean };

const MAX_OUTPUT = 4 * 1024 * 1024;
const KILL_AFTER_MS = 2000;
const CLEANUP_TIMEOUT_MS = 20000;

// Claude's command wrappers and reminders.
const COMMAND_TEXT = /^<(command-name|command-message|local-command-stdout|local-command-stderr|system-reminder)>/;

/**
 * What one viewer entry says, as { role, text }, or null: text only, so not a
 * tool result, and nothing of a side chain. Claude's api-request-blob records
 * are pieces of what it sends to the model, not of the conversation.
 */
function turnOf(e: ViewerEntry | null | undefined): Turn | null {
  if (!e || e.isMeta || e.isSidechain || e.type === 'api-request-blob') return null;
  const role = e.type === 'assistant' || e.message?.role === 'assistant'
    ? 'assistant'
    : (e.type === 'user' || e.message?.role === 'user') ? 'user' : null;
  if (!role) return null;
  const c = e.message?.content;
  const text = typeof c === 'string'
    ? c
    : Array.isArray(c) ? (c as Array<{ type?: unknown; text?: unknown } | null>).filter((b) => b && b.type === 'text' && typeof b.text === 'string').map((b) => b!.text as string).join('\n\n') : '';
  return text.trim() ? { role, text: text.trim() } : null;
}

/**
 * The conversation's turns from a transcript's viewer entries (the shape
 * transcript-reader.js gives for all three CLIs): what the user wrote and
 * what the assistant answered, text only, a run of the same role as one turn.
 * Tool results, Claude's command wrappers and side chains are left out.
 */
function turnsFromEntries(entries: unknown, count: number): Turn[] {
  if (!(count > 0)) return [];
  const turns: Turn[] = [];
  for (const e of (entries || []) as ViewerEntry[]) {
    const turn = turnOf(e);
    if (!turn || COMMAND_TEXT.test(turn.text)) continue;
    const last = turns[turns.length - 1];
    if (last && last.role === turn.role) last.text += `\n\n${turn.text}`;
    else turns.push(turn);
  }
  return turns.slice(-count);
}

/**
 * Runs `binary args` through the user's shell like a session's command:
 * `<shell> -l -i -c "<env files> exec <binary> <args>"`, the input on stdin.
 * Resolves `{ code, stdout, stderr, timedOut, cancelled }`; `onKill` gets a
 * function that stops the run (its whole process group on macOS and Linux).
 */
function runThroughShell(spec: ShellRun, deps: { spawn?: Spawn; platform?: string } = {}): Promise<ShellResult> {
  const { spawn = cp.spawn as Spawn, platform = process.platform } = deps;
  const { binary, args, stdin, cwd, env, timeoutMs, onKill } = spec;
  const { shell, extraArgs = [], envFiles = [], accountPrefix = '' } = spec.launch || {};
  return new Promise<ShellResult>((resolve) => {
    let cmd = quoteArgvForShell(shell as string, [binary, ...args]);
    if (isPosixShell(shell)) cmd = `${envSourcePrefix(shell as string, envFiles)}${accountPrefix}exec ${cmd}`;
    let child: ChildProcess;
    try {
      child = spawn(shell as string, shellArgs(shell as string, cmd, extraArgs), {
        cwd, env, stdio: ['pipe', 'pipe', 'pipe'], detached: platform !== 'win32', windowsHide: true,
      });
    } catch (err) {
      resolve({ code: -1, stdout: '', stderr: (err as Error).message, timedOut: false, cancelled: false });
      return;
    }
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    let cancelled = false;
    let done = false;
    let killTimer: ReturnType<typeof setTimeout> | null = null;
    const kill = (why: 'timeout' | 'cancel'): void => {
      if (done) return;
      if (why === 'timeout') timedOut = true;
      else cancelled = true;
      const signal = (sig: NodeJS.Signals): void => {
        try {
          if (platform !== 'win32' && child.pid) process.kill(-child.pid, sig);
          else child.kill(sig);
        } catch {
          try { child.kill(sig); } catch { /* gone */ }
        }
      };
      signal('SIGTERM');
      killTimer = setTimeout(() => signal('SIGKILL'), KILL_AFTER_MS);
    };
    const timer = (timeoutMs as number) > 0 ? setTimeout(() => kill('timeout'), timeoutMs) : null;
    if (onKill) onKill(() => kill('cancel'));
    child.stdout!.on('data', (d: Buffer | string) => { if (stdout.length < MAX_OUTPUT) stdout += d; });
    child.stderr!.on('data', (d: Buffer | string) => { if (stderr.length < MAX_OUTPUT) stderr += d; });
    child.stdin!.on('error', () => {}); // the CLI may exit before reading it all
    const finish = (code: number): void => {
      if (done) return;
      done = true;
      if (timer) clearTimeout(timer);
      if (killTimer) clearTimeout(killTimer);
      resolve({ code, stdout, stderr, timedOut, cancelled });
    };
    child.on('error', (err: Error) => { stderr += `\n${err.message}`; finish(-1); });
    child.on('close', (code: number | null) => finish(code == null ? -1 : code));
    child.stdin!.end(stdin || '');
  });
}

/**
 * deps:
 *   getSettings()                   the stored settings (normalized here)
 *   getContext(sessionId, runtime)  { runtime, isPlainTerminal, projectPath, project, version,
 *                                     entries, readEntries(), launch: { shell, extraArgs, envFiles }, env }
 *   run(spec)                       runThroughShell by default
 *   newOpencodeId()                 an id for OpenCode's helper session
 *   hideSession(id)                 keeps a helper session out of the lists (archived)
 *   tmpDir, fsImpl, now, log
 */
function createPromptImprover(deps: PromptImproverDeps) {
  const {
    getSettings, getContext, run = runThroughShell, newOpencodeId, hideSession = () => {},
    tmpDir = os.tmpdir(), fsImpl = fs, now = () => Date.now(), log = console,
  } = deps;
  const running = new Map<string, { cancelled: boolean; kill: (() => void) | null }>();

  function specFor(engine: string, { model, outFile, helperId }: { model: string; outFile: string | null; helperId: string | null }): RunSpec {
    if (engine === 'codex') return R.codexSpec({ model, outFile });
    if (engine === 'opencode') return R.opencodeSpec({ model, sessionId: helperId });
    return R.claudeSpec({ model });
  }

  function parse(engine: string, result: ShellResult, outFile: string | null): Parsed {
    if (engine === 'codex') {
      let fileText: string;
      try { fileText = fsImpl.readFileSync(outFile as string, 'utf8'); } catch { fileText = ''; }
      return R.parseCodex({ fileText, stderr: result.stderr, code: result.code });
    }
    if (engine === 'opencode') return R.parseOpencode(result);
    return R.parseClaude(result);
  }

  /**
   * Improves `prompt` for the session `sessionId`. options: { mode?, runtime? }
   * (`runtime` is the caller's idea of the session's CLI, for one main has
   * not seen yet). Resolves `{ ok: true, text, engine, mode, ms }` or
   * `{ ok: false, error, cancelled? }`.
   */
  async function improve(sessionId: unknown, prompt: unknown, options: { mode?: string; runtime?: string | null } = {}): Promise<ImproveResult> {
    if (typeof sessionId !== 'string' || !sessionId) return { ok: false, error: 'No session.' };
    const check = M.checkPrompt(prompt);
    if (!check.ok) return { ok: false, error: check.error as string };
    if (running.has(sessionId)) return { ok: false, error: 'This prompt is already being improved.' };
    const settings = M.normalizeSettings(getSettings());
    if (!settings.enabled) return { ok: false, error: 'The prompt improver is off in Settings.' };

    const control: { cancelled: boolean; kill: (() => void) | null } = { cancelled: false, kill: null };
    running.set(sessionId, control);
    const started = now();
    let outFile: string | null = null;
    let helperId: string | null = null;
    let ctx: ImproverContext | null | undefined = null;
    try {
      ctx = await getContext(sessionId, options.runtime || null);
      if (!ctx || ctx.isPlainTerminal) return { ok: false, error: 'Only a CLI session\'s prompt can be improved.' };
      const mode = M.MODES.includes(options.mode as string) ? options.mode as string : settings.context;
      const engine = M.engineFor(settings, ctx.runtime);
      let recent: Turn[] = [];
      if (mode === 'recent' && settings.recentTurns > 0 && ctx.readEntries) {
        try { recent = turnsFromEntries(await ctx.readEntries(), settings.recentTurns); } catch { recent = []; }
      }
      const input = M.buildImproverInput({
        template: settings.template, prompt, cli: ctx.runtime, version: ctx.version, project: ctx.project,
        mode, recent, entries: ctx.entries,
      });
      if (engine === 'codex') outFile = path.join(tmpDir, `axiboard-improver-${crypto.randomBytes(6).toString('hex')}.txt`);
      if (engine === 'opencode') {
        helperId = newOpencodeId();
        try { hideSession(helperId); } catch (err) { log.warn?.('[prompt-improver] hide', (err as Error).message); }
      }
      if (control.cancelled) return { ok: false, cancelled: true, error: 'Cancelled.' };
      const spec = specFor(engine, { model: settings.models[engine] || '', outFile, helperId });
      const result = await run({
        ...spec,
        stdin: input,
        cwd: ctx.projectPath || os.homedir(),
        env: { ...(ctx.env || {}), ...spec.env, NO_COLOR: '1' },
        launch: ctx.launch,
        timeoutMs: settings.timeoutSec * 1000,
        onKill: (kill) => {
          control.kill = kill;
          if (control.cancelled) kill();
        },
      });
      if (control.cancelled || result.cancelled) return { ok: false, cancelled: true, error: 'Cancelled.' };
      const failure = R.failureMessage(engine, { ...result, timeoutSec: settings.timeoutSec });
      if (failure) return { ok: false, error: failure };
      const parsed = parse(engine, result, outFile);
      if (parsed.error) return { ok: false, error: `${R.LABELS[engine]}: ${parsed.error}` };
      const text = M.extractImproved(parsed.text);
      if (!text) return { ok: false, error: `${R.LABELS[engine]} gave back no prompt.` };
      return { ok: true, text, engine, mode, ms: now() - started };
    } catch (err) {
      log.error?.('[prompt-improver]', err);
      return { ok: false, error: (err as Error).message || String(err) };
    } finally {
      running.delete(sessionId);
      if (outFile) {
        try { fsImpl.rmSync(outFile, { force: true }); } catch { /* already gone */ }
      }
      if (helperId) {
        // Not awaited: the answer is ready, the helper session goes in the background.
        const id = helperId;
        Promise.resolve()
          .then(() => run({
            ...R.opencodeCleanupSpec(id), stdin: '', cwd: (ctx && ctx.projectPath) || os.homedir(),
            env: { ...((ctx && ctx.env) || {}), NO_COLOR: '1' }, launch: ctx && ctx.launch, timeoutMs: CLEANUP_TIMEOUT_MS,
          }))
          .then((r) => { if (r && r.code !== 0) log.warn?.(`[prompt-improver] opencode session delete ${id}: ${R.errorLine(r.stderr)}`); })
          .catch((err: Error) => log.warn?.('[prompt-improver] cleanup', err.message));
      }
    }
  }

  /** Stops the run for `sessionId`; false when there is none. */
  function cancel(sessionId: string): boolean {
    const control = running.get(sessionId);
    if (!control) return false;
    control.cancelled = true;
    if (control.kill) control.kill();
    return true;
  }

  function isRunning(sessionId: string): boolean {
    return running.has(sessionId);
  }

  return { improve, cancel, isRunning };
}

export { createPromptImprover, runThroughShell, turnOf, turnsFromEntries, COMMAND_TEXT };
