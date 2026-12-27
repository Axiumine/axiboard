// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// opencode-runner.ts: runs one stage, a judge's or the builder's, on OpenCode (OpenRouter's models) through the user's shell and
// gives back what the Claude runner gives, in the same shape (agent-stage.d.ts). OpenCode has no output schema and no spending
// cap of its own, so:
//   - the answer is the JSON in the last text of the model, checked against the stage's schema (schemaProblem); one that is
//     not valid gets one repair round in the same OpenCode session (`--session` remembers the first round, verified), and a
//     second failure fails the stage. A delivery tool (a local MCP server with one `submit_result` tool) was not chosen: it needs
//     a script shipped in the build and a program to run it, and the repair round gives the same guarantee with nothing to ship.
//   - the cost of each step is added up as the stream comes, and the run is stopped when it passes the stage's budget;
//   - the exit code means nothing: an error event does (opencode-events.ts).
// The key of OpenRouter is read when a run starts. A judge gets it in the environment of that run only; a builder, which has a
// shell, never gets it (opencode-builder.ts). It is not in the arguments, the config, the log or an error text (everything printed
// is scrubbed of it).

import type { ShellResult, ShellRun } from '../shell-run';
import type { AgentErrorKind, AgentStageResult, AgentStageSpec } from './agent-stage';
import { opencodeArgs, opencodeConfig, opencodeEnv, modelProblem } from './opencode-args';
import type { OpenCodeRun } from './opencode-args';
import { prepareBuilder } from './opencode-builder';
import type { BuilderDeps, Prepared } from './opencode-builder';
import { classifyError, createOpenCodeReader } from './opencode-events';
import type { OpenCodeReading } from './opencode-events';
import type { FolderScan } from './opencode-folder';
import { createLogFilter } from './stage-stream';
import { schemaProblem } from './stage-validate';
import { messageOf } from '../../common/unknown-values';

interface OpenCodeRunnerDeps extends BuilderDeps {
  run: (spec: ShellRun) => Promise<ShellResult>;
  /** The path or the name of the opencode program. */
  binary: () => string;
  /** The saved key of OpenRouter, or null. */
  apiKey: () => Promise<string | null>;
  /** A key is saved but this computer could not decrypt it: the refusal says to save it again. */
  keyUnreadable?: () => boolean;
  /** Links and secret files of the judge's folder (opencode-folder.ts scanFolder). */
  inspect: (cwd: string, allowed: string[]) => FolderScan;
  /** A folder made for this run alone, and its removal. */
  scratch: { make: () => string; remove: (dir: string) => void };
  now: () => number;
  /** The provider said it takes no requests for a while (quota, rate, the free limit): the factory can pause OpenCode until then. */
  onLimit?: (info: { kind: 'quota' | 'rate'; retryAfterMs: number | null }) => void;
}

type Dict = Record<string, unknown>;

/** What one round of the run said, with the shell's own answer. */
interface Round {
  shell: ShellResult;
  reading: OpenCodeReading;
  overBudget: boolean;
}

interface Context {
  spec: AgentStageSpec;
  deps: OpenCodeRunnerDeps;
  run: OpenCodeRun;
  env: NodeJS.ProcessEnv;
  launch: AgentStageSpec['launch'];
  key: string;
  startedAt: number;
  schema: Dict;
  /** The builder's conversation, kept for the next round; a judge keeps none. */
  sessionId: string | null;
}

const STDERR_CHARS = 500;
const MIN_ROUND_MS = 1000;
const NO_USAGE = { input: 0, cachedInput: 0, output: 0, reasoning: 0 };

const isDict = (value: unknown): value is Dict => typeof value === 'object' && value !== null && !Array.isArray(value);

/** The text inside the first code fence of a text (without the word `json` that may open it), or ''. */
function fencedOf(text: string): string {
  const open = text.indexOf('```');
  const close = open === -1 ? -1 : text.indexOf('```', open + 3);
  if (close === -1) return '';
  const body = text.slice(open + 3, close).trimStart();
  return body.slice(0, 4).toLowerCase() === 'json' ? body.slice(4) : body;
}

/** The JSON object in the model's text: the whole of it, or inside a code fence, or from the first `{` to the last `}`. */
function jsonObjectOf(text: string): Dict | null {
  const braces = text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1);
  for (const candidate of [text.trim(), fencedOf(text), braces]) {
    try {
      const parsed: unknown = JSON.parse(candidate);
      if (isDict(parsed)) return parsed;
    } catch {
      // The next way of reading it.
    }
  }
  return null;
}

const ASK = 'Answer with one JSON object and nothing else: no text before or after it and no code fence. It must follow this JSON Schema:';

/** The stage's prompt, with the way to answer: OpenCode has no output schema to give the CLI. */
const firstPrompt = (spec: AgentStageSpec): string => `${spec.prompt}\n\n${ASK}\n${spec.jsonSchema}`;

const repairPrompt = (problem: string): string => `Your last answer cannot be used: ${problem}. Answer again with one JSON object that follows the schema, and nothing else.`;

/** The end of what the CLI wrote on stderr. */
function stderrTail(stderr: string): string {
  return stderr
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(-5)
    .join(' ')
    .slice(-STDERR_CHARS);
}

/** Replaces the key wherever a text has it. */
const scrubbed = (text: string, key: string): string => (key === '' ? text : text.split(key).join('[key]'));

/** One run of the CLI: the prompt to stdin, the stream read and logged live, the run stopped when it passes the budget. */
async function runRound(context: Context, prompt: string, spent: number): Promise<Round> {
  const { spec, deps, run, env, launch, key } = context;
  const reader = createOpenCodeReader();
  let stop: (() => void) | null = null;
  let overBudget = false;
  // The login shell's startup files may print a banner first: the log begins at the first JSON line (stage-stream.ts).
  const log = createLogFilter((text) => {
    if (spec.logFile !== undefined) deps.appendLog?.(spec.logFile, scrubbed(text, key));
  });
  const remaining = Math.max(MIN_ROUND_MS, spec.timeoutMs - (deps.now() - context.startedAt));
  const shell = await deps.run({
    cli: 'opencode',
    binary: deps.binary(),
    args: opencodeArgs(run),
    stdin: prompt,
    cwd: spec.cwd,
    env,
    launch,
    timeoutMs: remaining,
    onKill: (kill) => {
      stop = kill;
      spec.onKill?.(kill);
    },
    onStdout: (chunk) => {
      reader.push(chunk);
      log(chunk);
      spec.onOutput?.(chunk);
      if (!overBudget && spent + reader.reading().costUsd > spec.maxBudgetUsd) {
        overBudget = true;
        stop?.();
      }
    },
  });
  if (reader.reading().events === 0) reader.push(shell.stdout);
  reader.end();
  return { shell, reading: reader.reading(), overBudget };
}

function plus(one: OpenCodeReading['usage'], two: OpenCodeReading['usage']): OpenCodeReading['usage'] {
  return {
    input: one.input + two.input,
    cachedInput: one.cachedInput + two.cachedInput,
    output: one.output + two.output,
    reasoning: one.reasoning + two.reasoning,
  };
}

/** What the rounds so far cost, and used. */
interface Spent {
  costUsd: number;
  usage: OpenCodeReading['usage'];
  denials: string[];
}

function addRound(spent: Spent, round: Round): Spent {
  return {
    costUsd: spent.costUsd + round.reading.costUsd,
    usage: plus(spent.usage, round.reading.usage),
    denials: [...spent.denials, ...round.reading.denials],
  };
}

/** What a failed result needs to know of the run. */
type Clock = Pick<Context, 'deps' | 'key' | 'startedAt'> & { sessionId?: string | null };

const NOTHING_SPENT: Spent = { costUsd: 0, usage: NO_USAGE, denials: [] };

/** A result that did not work out. */
function failed(clock: Clock, spent: Spent, flags: Partial<AgentStageResult>, error: string): AgentStageResult {
  return {
    ok: false,
    structured: null,
    costUsd: spent.costUsd,
    sessionId: clock.sessionId ?? null,
    denials: [...spent.denials],
    durationMs: clock.deps.now() - clock.startedAt,
    error: scrubbed(error, clock.key),
    timedOut: false,
    cancelled: false,
    provider: 'opencode',
    usage: spent.usage,
    errorKind: 'other',
    costEstimated: true,
    ...flags,
  };
}

/** Why a round has no answer, or null when it ran to a text. */
function stopped(context: Context, round: Round, spent: Spent): AgentStageResult | null {
  const { shell, reading } = round;
  if (round.overBudget) {
    const text = `Stopped: the stage spent $${spent.costUsd.toFixed(4)}, over its budget of $${context.spec.maxBudgetUsd}.`;
    return failed(context, spent, {}, text);
  }
  if (shell.timedOut) return failed(context, spent, { timedOut: true, errorKind: 'timeout' }, `Timed out after ${Math.round(context.spec.timeoutMs / 1000)} seconds.`);
  if (shell.cancelled) return failed(context, spent, { cancelled: true }, 'Cancelled.');
  if (reading.error !== null) {
    const { message, kind } = classifyError(reading.error, context.run.model);
    if (kind === 'quota' || kind === 'rate') context.deps.onLimit?.({ kind, retryAfterMs: reading.error.retryAfterMs });
    return failed(context, spent, { errorKind: kind }, message);
  }
  if (reading.text.trim() !== '') return null;
  const tail = stderrTail(shell.stderr);
  const why = reading.events === 0 ? `No result from OpenCode (exit code ${shell.code}).` : 'OpenCode gave no answer.';
  return failed(context, spent, {}, [why, tail].filter(Boolean).join(' '));
}

/** The answer of a round and what is wrong with it, or the result that ends the stage. */
function judged(context: Context, round: Round, spent: Spent): { answer: Dict } | { problem: string } | { end: AgentStageResult } {
  const end = stopped(context, round, spent);
  if (end !== null) return { end };
  const answer = jsonObjectOf(round.reading.text);
  if (answer === null) return { problem: 'it is not a JSON object' };
  const problem = schemaProblem(answer, context.schema);
  return problem === null ? { answer } : { problem };
}

async function judge(context: Context): Promise<AgentStageResult> {
  let spent = NOTHING_SPENT;
  let prompt = firstPrompt(context.spec);
  let last = '';
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const round = await runRound(context, prompt, spent.costUsd);
    spent = addRound(spent, round);
    const verdict = judged(context, round, spent);
    if ('end' in verdict) return verdict.end;
    if ('answer' in verdict) {
      return {
        ok: true,
        structured: verdict.answer,
        costUsd: spent.costUsd,
        sessionId: context.sessionId,
        denials: spent.denials,
        durationMs: context.deps.now() - context.startedAt,
        error: null,
        timedOut: false,
        cancelled: false,
        provider: 'opencode',
        usage: spent.usage,
        costEstimated: true,
      };
    }
    last = verdict.problem;
    prompt = repairPrompt(last);
  }
  return failed(context, spent, {}, `The answer is not valid: ${last}.`);
}

const UNREADABLE = 'The saved OpenRouter key cannot be read on this computer (it may come from another keychain or an older version): save it again in the factory settings.';

/** What stops a stage before any run: a model or a key that cannot be used. */
function refusal(spec: AgentStageSpec, key: string | null, unreadable: boolean): { error: string; kind: AgentErrorKind } | null {
  const problem = modelProblem(spec.model);
  if (problem !== null) return { error: problem, kind: 'other' };
  if (key !== null) return null;
  return { error: unreadable ? UNREADABLE : 'Save an OpenRouter key in the factory settings first.', kind: 'auth' };
}

const TOO_BIG = 'The folder is too big to check for links that leave it, so OpenCode cannot judge it.';

/** The run of a judge: a session and a database of its own, and the key in its environment. */
function prepareJudge(spec: AgentStageSpec, deps: OpenCodeRunnerDeps, found: { key: string; folder: FolderScan; dir: string }): Prepared {
  const { key, folder, dir } = found;
  const run: OpenCodeRun = { model: spec.model, sessionId: `ses_${deps.newId()}`, dbFile: `${dir}/opencode.db`, dir };
  return { run, env: opencodeEnv(spec.env, run, opencodeConfig(spec.addDirs, folder), key), launch: spec.launch, close: () => {} };
}

/** Sets the run up, a judge's or the builder's, runs its rounds and ends what was opened for it. */
async function runPrepared(spec: AgentStageSpec, deps: OpenCodeRunnerDeps, found: { key: string; folder: FolderScan; dir: string }): Promise<AgentStageResult> {
  const builder = spec.mode === 'builder';
  const startedAt = deps.now();
  const prepared = builder ? await prepareBuilder(spec, deps, found) : prepareJudge(spec, deps, found);
  const { run, env, launch } = prepared;
  try {
    const sessionId = builder ? run.sessionId : null;
    // Said before the work, so a restart can go on with it.
    if (sessionId !== null) spec.onSession?.(sessionId);
    return await judge({ spec, deps, run, env, launch, key: found.key, startedAt, schema: JSON.parse(spec.jsonSchema) as Dict, sessionId });
  } finally {
    prepared.close();
  }
}

/** Removes the run's folder; one that stays is the system's to clean, and is no reason to lose the answer. */
function removeQuietly(deps: OpenCodeRunnerDeps, dir: string): void {
  try {
    deps.scratch.remove(dir);
  } catch {
    // The temporary folder is cleaned by the system in time.
  }
}

/** Runs one stage on OpenCode and gives back the same result as the other providers. */
async function runOpenCodeStage(spec: AgentStageSpec, deps: OpenCodeRunnerDeps): Promise<AgentStageResult> {
  const key = await deps.apiKey();
  const clock: Clock = { deps, key: key ?? '', startedAt: deps.now() };
  const refused = refusal(spec, key, deps.keyUnreadable?.() === true);
  if (refused !== null) return failed(clock, NOTHING_SPENT, { errorKind: refused.kind }, refused.error);
  let dir = '';
  try {
    dir = deps.scratch.make();
    const folder = deps.inspect(spec.cwd, spec.addDirs);
    // A builder has a shell: rules for the links are no barrier it would miss, so a big worktree does not stop it.
    if (folder.tooBig && spec.mode === 'judge') return failed(clock, NOTHING_SPENT, {}, TOO_BIG);
    return await runPrepared(spec, deps, { key: clock.key, folder, dir });
  } catch (error) {
    return failed(clock, NOTHING_SPENT, {}, `OpenCode could not run: ${messageOf(error)}`);
  } finally {
    if (dir !== '') removeQuietly(deps, dir);
  }
}

export { runOpenCodeStage };
export type { OpenCodeRunnerDeps };
