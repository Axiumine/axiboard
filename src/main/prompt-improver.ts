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
import crypto from 'crypto';
import * as R from './prompt-improver-runners';
import * as Model from '../../shared/src/prompt-improver-model';
import type { RunSpec, Parsed } from './prompt-improver-runners';
import { runThroughShell } from './shell-run';
import type { Launch, ShellRun, ShellResult } from './shell-run';
import { fieldOf, fieldsOf, messageOf, isList } from '../common/unknown-values';
import { present } from '../common/present';

/** The settings as the shared model normalizes them (only what is read here). */
interface ImproverSettings {
  enabled: boolean;
  engine: Model.ImproverEngine;
  context: string;
  recentTurns: number;
  template: string | null;
  models: Record<string, string>;
  timeoutSec: number;
}

/** What is used of the shared model (shared's prompt-improver-model). */
interface PromptImproverModel {
  MODES: readonly string[];
  checkPrompt(prompt: unknown): { ok: boolean; error?: string };
  normalizeSettings(raw: unknown): ImproverSettings;
  engineFor(settings: ImproverSettings, runtime: unknown): string;
  buildImproverInput(input: { template?: string | null; prompt: unknown; cli?: unknown; version?: unknown; project?: unknown; mode?: string; recent?: readonly Turn[]; entries?: unknown } | null | undefined): string;
  extractImproved(text: string | undefined): string | null;
}
// What the session gives the model is passed on as it came: the model reads each part with its own checks.
const M: PromptImproverModel = Model;

/** One turn of the conversation, text only. */
export interface Turn {
  role: 'user' | 'assistant';
  text: string;
}

/** What a session gives the improver (main's getContext). */
interface ImproverContext {
  runtime?: string;
  isPlainTerminal?: boolean;
  projectPath?: string;
  project?: unknown;
  version?: unknown;
  entries?: unknown;
  readEntries?: (turns: number) => unknown;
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

export type ImproveResult = { ok: true; text: string; engine: string; mode: string; ms: number } | { ok: false; error: string; cancelled?: boolean };

const CLEANUP_TIMEOUT_MS = 20000;

// Claude's command wrappers and reminders.
const COMMAND_TEXT = /^<(command-name|command-message|local-command-stdout|local-command-stderr|system-reminder)>/;

/** Who said an entry, or null when it is neither side of the conversation. */
function roleOf(entry: Record<string, unknown>, message: Record<string, unknown>): Turn['role'] | null {
  if (entry.type === 'assistant' || message.role === 'assistant') return 'assistant';
  return entry.type === 'user' || message.role === 'user' ? 'user' : null;
}

/**
 * What one viewer entry says, as { role, text }, or null: text only, so not a
 * tool result, and nothing of a side chain. Claude's api-request-blob records
 * are pieces of what it sends to the model, not of the conversation.
 */
function turnOf(entry: unknown): Turn | null {
  const e = fieldsOf(entry);
  if (e.isMeta || e.isSidechain || e.type === 'api-request-blob') return null;
  const message = fieldsOf(e.message);
  const role = roleOf(e, message);
  if (!role) return null;
  const c = message.content;
  const said = typeof c === 'string' ? c : textBlocks(c).join('\n\n');
  return said.trim() ? { role, text: said.trim() } : null;
}

/** The words of the text blocks of a message's content. */
function textBlocks(content: unknown): string[] {
  const blocks = (isList(content) ? content : []).map(fieldsOf).filter((block) => block.type === 'text');
  return blocks.map((block) => block.text).filter((words): words is string => typeof words === 'string');
}

/**
 * The conversation's turns from a transcript's viewer entries (the shape
 * transcript-reader.js gives for all three CLIs): what the user wrote and
 * what the assistant answered, text only, a run of the same role as one turn.
 * Tool results, Claude's command wrappers and side chains are left out.
 */
function turnsFromEntries(entries: unknown, count: number): Turn[] {
  // No count, or none to give: a number that is no number asks for none either.
  if (!count || count <= 0) return [];
  const turns: Turn[] = [];
  for (const e of isList(entries) ? entries : []) {
    const turn = turnOf(e);
    if (!turn || COMMAND_TEXT.test(turn.text)) continue;
    const last = turns[turns.length - 1];
    if (last && last.role === turn.role) last.text += `\n\n${turn.text}`;
    else turns.push(turn);
  }
  return turns.slice(-count);
}

type Control = { cancelled: boolean; kill: (() => void) | null };

/** The deps with what is left out filled in. */
function withDefaults(deps: PromptImproverDeps) {
  const { getSettings, getContext, run = runThroughShell, newOpencodeId, hideSession = () => {}, tmpDir = os.tmpdir(), fsImpl = fs, now = () => Date.now(), log = console } = deps;
  return { getSettings, getContext, run, newOpencodeId, hideSession, tmpDir, fsImpl, now, log };
}

type Improver = ReturnType<typeof withDefaults>;

interface ImproveOptions {
  mode?: string;
  runtime?: string | null;
}

/** One run for a session, with what it made that has to be cleared. */
interface Attempt {
  sessionId: string;
  prompt: unknown;
  options: ImproveOptions;
  settings: ImproverSettings;
  control: Control;
  started: number;
  outFile: string;
  helperId: string | null;
  ctx: ImproverContext | null;
}

const cancelled = (): ImproveResult => ({ ok: false, cancelled: true, error: 'Cancelled.' });

/** Read when asked: `cancel` may have come while something was waited for. */
const wasCancelled = (control: Control): boolean => control.cancelled;

function specFor(engine: string, { model, outFile, helperId }: { model: string; outFile: string; helperId: string | null }): RunSpec {
  if (engine === 'codex') return R.codexSpec({ model, outFile });
  if (engine === 'opencode') return R.opencodeSpec({ model, sessionId: helperId });
  return R.claudeSpec({ model });
}

function parse(fsImpl: Improver['fsImpl'], engine: string, result: ShellResult, outFile: string): Parsed {
  if (engine === 'codex') {
    let fileText: string;
    try {
      fileText = fsImpl.readFileSync(outFile, 'utf8');
    } catch {
      fileText = '';
    }
    return R.parseCodex({ fileText, stderr: result.stderr, code: result.code });
  }
  if (engine === 'opencode') return R.parseOpencode(result);
  return R.parseClaude(result);
}

async function recentTurns(ctx: ImproverContext, mode: string, count: number): Promise<Turn[]> {
  if (mode === 'recent' && count > 0 && ctx.readEntries) {
    try {
      return turnsFromEntries(await ctx.readEntries(count), count);
    } catch {
      return [];
    }
  }
  return [];
}

/** The file or the helper session a run of this CLI needs, noted on the attempt so that it is cleared. */
function prepare({ tmpDir, newOpencodeId, hideSession, log }: Improver, attempt: Attempt, engine: string): void {
  if (engine === 'codex') attempt.outFile = path.join(tmpDir, `axiboard-improver-${crypto.randomBytes(6).toString('hex')}.txt`);
  if (engine !== 'opencode') return;
  attempt.helperId = newOpencodeId();
  try {
    hideSession(attempt.helperId);
  } catch (err) {
    log.warn?.('[prompt-improver] hide', messageOf(err));
  }
}

function runCli({ run }: Improver, attempt: Attempt, ctx: ImproverContext, { engine, input }: { engine: string; input: string }): Promise<ShellResult> {
  const { settings, control, outFile, helperId } = attempt;
  const spec = specFor(engine, { model: settings.models[engine] || '', outFile, helperId });
  return run({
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
}

/** What a run that ended on its own gave. */
function outcome(deps: Improver, attempt: Attempt, { engine, mode, result }: { engine: string; mode: string; result: ShellResult }): ImproveResult {
  const failure = R.failureMessage(engine, { ...result, timeoutSec: attempt.settings.timeoutSec });
  if (failure) return { ok: false, error: failure };
  const parsed = parse(deps.fsImpl, engine, result, attempt.outFile);
  if (parsed.error) return { ok: false, error: `${R.LABELS[engine]}: ${parsed.error}` };
  const text = M.extractImproved(parsed.text);
  if (!text) return { ok: false, error: `${R.LABELS[engine]} gave back no prompt.` };
  return { ok: true, text, engine, mode, ms: deps.now() - attempt.started };
}

async function rewrite(deps: Improver, attempt: Attempt): Promise<ImproveResult> {
  const { sessionId, prompt, options, settings, control } = attempt;
  const ctx = await deps.getContext(sessionId, options.runtime || null);
  if (!ctx || ctx.isPlainTerminal) return { ok: false, error: "Only a CLI session's prompt can be improved." };
  attempt.ctx = ctx;
  const mode = M.MODES.find((known) => known === options.mode) ?? settings.context;
  const engine = M.engineFor(settings, ctx.runtime);
  const recent = await recentTurns(ctx, mode, settings.recentTurns);
  const input = M.buildImproverInput({
    template: settings.template,
    prompt,
    cli: ctx.runtime,
    version: ctx.version,
    project: ctx.project,
    mode,
    recent,
    entries: ctx.entries,
  });
  prepare(deps, attempt, engine);
  if (wasCancelled(control)) return cancelled();
  const result = await runCli(deps, attempt, ctx, { engine, input });
  if (wasCancelled(control) || result.cancelled) return cancelled();
  return outcome(deps, attempt, { engine, mode, result });
}

/** Not awaited: the answer is ready, the helper session goes in the background. */
function deleteHelper({ run, log }: Improver, id: string, ctx: ImproverContext | null): void {
  Promise.resolve()
    .then(() =>
      run({
        ...R.opencodeCleanupSpec(id),
        stdin: '',
        cwd: (ctx && ctx.projectPath) || os.homedir(),
        env: { ...((ctx && ctx.env) || {}), NO_COLOR: '1' },
        launch: ctx && ctx.launch,
        timeoutMs: CLEANUP_TIMEOUT_MS,
      }),
    )
    .then((r: ShellResult | undefined) => {
      if (r && r.code !== 0) log.warn?.(`[prompt-improver] opencode session delete ${id}: ${R.errorLine(r.stderr)}`);
    })
    .catch((err: unknown) => log.warn?.('[prompt-improver] cleanup', fieldOf(err, 'message')));
}

function cleanUp(deps: Improver, { outFile, helperId, ctx }: Attempt): void {
  if (outFile) {
    try {
      deps.fsImpl.rmSync(outFile, { force: true });
    } catch {
      /* already gone */
    }
  }
  if (helperId) deleteHelper(deps, helperId, ctx);
}

/** The run a request starts, or why it starts none. */
function admit(deps: Improver, running: Map<string, Control>, { sessionId, prompt, options }: { sessionId: unknown; prompt: unknown; options: ImproveOptions }): { error: string } | Attempt {
  if (typeof sessionId !== 'string' || !sessionId) return { error: 'No session.' };
  const check = M.checkPrompt(prompt);
  if (!check.ok) return { error: present(check.error, 'reason to refuse the prompt') };
  if (running.has(sessionId)) return { error: 'This prompt is already being improved.' };
  const settings = M.normalizeSettings(deps.getSettings());
  if (!settings.enabled) return { error: 'The prompt improver is off in Settings.' };
  const control: Control = { cancelled: false, kill: null };
  running.set(sessionId, control);
  return { sessionId, prompt, options, settings, control, started: deps.now(), outFile: '', helperId: null, ctx: null };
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
  const improver = withDefaults(deps);
  const running = new Map<string, Control>();

  /**
   * Improves `prompt` for the session `sessionId`. options: { mode?, runtime? }
   * (`runtime` is the caller's idea of the session's CLI, for one main has
   * not seen yet). Resolves `{ ok: true, text, engine, mode, ms }` or
   * `{ ok: false, error, cancelled? }`.
   */
  async function improve(sessionId: unknown, prompt: unknown, options: ImproveOptions = {}): Promise<ImproveResult> {
    const attempt = admit(improver, running, { sessionId, prompt, options });
    if ('error' in attempt) return { ok: false, error: attempt.error };
    try {
      return await rewrite(improver, attempt);
    } catch (err) {
      improver.log.error?.('[prompt-improver]', err);
      return { ok: false, error: messageOf(err) || String(err) };
    } finally {
      running.delete(attempt.sessionId);
      cleanUp(improver, attempt);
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

export { createPromptImprover, turnOf, turnsFromEntries, COMMAND_TEXT };
