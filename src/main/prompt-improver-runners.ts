// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// prompt-improver-runners.js — how each CLI is run once, out of sight, to
// rewrite a prompt, and how its answer is read (prompt-improver.js runs them).
//
// Every run uses the CLI the user installed and signed in to, unmodified:
// the user's own subscription, no API key. The prompt goes in on stdin,
// never on the command line. Nothing is left behind for the session lists:
//
//   - Claude Code: `claude -p --no-session-persistence` writes no transcript;
//     `--safe-mode` keeps the user's CLAUDE.md, rules, skills, plugins, hooks
//     and MCP servers out (the app lists the session's own in the prompt) but
//     keeps the sign-in and the model. `--bare` would not: it skips the OAuth
//     sign-in. No tools, one turn.
//   - Codex: `codex exec --ephemeral` writes no rollout; read-only sandbox;
//     the answer is read from the `-o` file, so whatever the shell prints
//     cannot get in the way. The originator tag keeps codex.js from taking
//     the run for a session the app launched (`axiboard_` prefix).
//   - OpenCode 2.x: `opencode run --session <id>` with an id the app chose
//     (marked archived before the run), deleted afterwards with
//     `opencode session delete` (`--archived` does not archive, 2.4.2).
//
// Verified with Claude Code 2.1.332, Codex 0.167.0 and 0.172.0, OpenCode 2.4.2.

// The shared model (it runs in the page too): only its system prompt is used here.
import { SYSTEM_PROMPT } from '../../shared/src/prompt-improver-model';
import { fieldsOf } from '../common/unknown-values';

/** The CLIs a prompt can be improved with. */
export type ImproverCli = 'claude' | 'codex' | 'opencode';

/** How one CLI is run: the program, its arguments and the variables it gets on top of the session's. */
export interface RunSpec {
  cli: ImproverCli;
  binary: string;
  args: string[];
  env: Record<string, string>;
  /** OpenCode only: the id of the session the run uses (deleted afterwards). */
  helperSession?: string;
}

/** What a runner's answer comes down to: the text, or what went wrong. */
export type Parsed = { text: string; error?: undefined } | { error: string; text?: undefined };

/** What a finished run printed. */
export interface RunOutput {
  stdout?: string;
  stderr?: string;
  code?: number | null;
}

const LABELS: Record<string, string> = { claude: 'Claude Code', codex: 'Codex', opencode: 'OpenCode' };

// eslint-disable-next-line no-control-regex, sonarjs/no-control-regex -- the escape sequences of a terminal are what is looked for
const ANSI = /\u001b\[[0-9;?]*[ -/]*[@-~]|\u001b][^\u0007\u001b]*(\u0007|\u001b\\)/g;

const asText = (value: unknown): string => String(value);

function stripAnsi(text: unknown): string {
  return asText(text || '').replace(ANSI, '');
}

/** The last line that says what went wrong, from a CLI's stderr. */
function errorLine(stderr: unknown): string {
  const lines = stripAnsi(stderr)
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  for (const l of [...lines].reverse()) {
    if (/\berror\b|failed|not found|denied|unauthori[sz]ed|forbidden|invalid|expired|log ?in|rate limit|quota|token/i.test(l)) {
      return l
        .replace(/^.*?\bERROR:?\s*/, '')
        .replace(/^Error:\s*/, '')
        .slice(0, 300);
    }
  }
  return lines.slice(-1).join('').slice(0, 300);
}

// --- Claude Code ---

function claudeSpec({ model }: { model?: string } = {}): RunSpec {
  const args = ['-p', '--safe-mode', '--output-format', 'json', '--no-session-persistence', '--tools', '', '--max-turns', '1', '--system-prompt', SYSTEM_PROMPT, '--effort', 'low'];
  if (model) args.push('--model', model);
  return { cli: 'claude', binary: 'claude', args, env: {} };
}

/** The JSON object a line of a run's output holds; null for a line that holds none. */
function objectOf(raw: string): Record<string, unknown> | null {
  const line = raw.trim();
  if (!line.startsWith('{')) return null;
  try {
    const value: unknown = JSON.parse(line);
    return fieldsOf(value);
  } catch {
    return null;
  }
}

/** What the result line of a Claude Code run says: its text, or why it has none. */
function claudeResult(d: Record<string, unknown>): Parsed {
  if (d.is_error || d.subtype !== 'success') return { error: stripAnsi(asText(d.result || d.subtype || 'Claude Code stopped with an error.')).slice(0, 300) };
  return { text: asText(d.result || '') };
}

/** `{ text }` or `{ error }` from `claude -p --output-format json`: the last JSON line of type result. */
function parseClaude({ stdout, stderr, code }: RunOutput): Parsed {
  for (const raw of (stdout || '').split(/\r?\n/).reverse()) {
    const d = objectOf(raw);
    if (d?.type === 'result') return claudeResult(d);
  }
  return { error: errorLine(stderr) || (code ? `Claude Code exited with code ${code}.` : 'Claude Code gave back no answer.') };
}

// --- Codex ---

function codexSpec({ model, outFile }: { model?: string; outFile?: string | null } = {}): RunSpec {
  const args = ['exec', '--ephemeral', '--skip-git-repo-check', '--sandbox', 'read-only', '-o', String(outFile)];
  if (model) args.push('-m', model);
  args.push('-');
  return { cli: 'codex', binary: 'codex', args, env: { CODEX_INTERNAL_ORIGINATOR_OVERRIDE: 'axiboard_improver' } };
}

/** `{ text }` or `{ error }`: the `-o` file, or what stderr says went wrong. */
function parseCodex({ fileText, stderr, code }: { fileText?: string; stderr?: string; code?: number | null }): Parsed {
  if (code === 0 && fileText && fileText.trim()) return { text: fileText };
  return { error: errorLine(stderr) || (code ? `Codex exited with code ${code}.` : 'Codex gave back no answer.') };
}

// --- OpenCode ---

function opencodeSpec({ model, sessionId }: { model?: string; sessionId?: string | null } = {}): RunSpec {
  const id = String(sessionId);
  const args = ['run', '--session', id, '--format', 'json'];
  if (model) args.push('-m', model);
  return { cli: 'opencode', binary: 'opencode', args, env: {}, helperSession: id };
}

/** The words of a line of `opencode run --format json` that says the run failed. */
function opencodeError(event: Record<string, unknown>): string {
  const error = fieldsOf(event.error || event.part);
  return asText(error.message || fieldsOf(error.data).message || error.name || 'OpenCode stopped with an error.').slice(0, 300);
}

/** What the lines of `opencode run --format json` say: the text parts, in order, and the last error. */
function opencodeSaid(stdout: string): { texts: string[]; error: string | null } {
  const texts: string[] = [];
  let error: string | null = null;
  for (const raw of stdout.split(/\r?\n/)) {
    const event = objectOf(raw);
    if (!event) continue;
    const text = event.type === 'text' ? fieldsOf(event.part).text : undefined;
    if (typeof text === 'string') texts.push(text);
    if (event.type === 'error') error = opencodeError(event);
  }
  return { texts, error };
}

/** `{ text }` or `{ error }` from `opencode run --format json`: the text parts, in order, or only the last one. */
function parseOpencode({ stdout, stderr, code }: RunOutput, { last = false }: { last?: boolean } = {}): Parsed {
  const { texts, error } = opencodeSaid(stdout || '');
  if (texts.length) return { text: texts.slice(last ? -1 : 0).join('\n') };
  return { error: error || errorLine(stderr) || (code ? `OpenCode exited with code ${code}.` : 'OpenCode gave back no answer.') };
}

function opencodeCleanupSpec(sessionId: string): RunSpec {
  return { cli: 'opencode', binary: 'opencode', args: ['session', 'delete', sessionId], env: {} };
}

/** A message for a run that did not finish well, with the page of Settings (`page`) that can help. */
function failureMessage(cli: string, { code, timedOut, timeoutSec, stderr, page = 'Prompt improver' }: { code?: number | null; timedOut?: boolean; timeoutSec?: number; stderr?: string; page?: string }): string | null {
  const label = LABELS[cli] || cli;
  if (timedOut) return `${label} took longer than ${timeoutSec} s. You can raise the limit in Settings → ${page}.`;
  if (code === 127 || /command not found|not found: /i.test(stripAnsi(stderr))) {
    return `${label} was not found in your login shell. Install it, or pick another CLI in Settings → ${page}.`;
  }
  return null;
}

export { LABELS, stripAnsi, errorLine, claudeSpec, parseClaude, codexSpec, parseCodex, opencodeSpec, parseOpencode, opencodeCleanupSpec, failureMessage };
