// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// claude-args.ts: the arguments of one headless Claude run of the software factory. A judge only
// reads, and only its working folder and the folders it was given (the job folder), never a credential
// file, and answers with a structured verdict, keeping no session; a builder edits and commits in its
// worktree, can never push or call gh, and keeps its session to be resumed.
// The prompt is not an argument: it goes to the CLI's stdin.
//
// What a judge may read, verified with the real CLI (claude 2.1.352, haiku, a throwaway folder outside the
// repository, dontAsk mode): `--tools Read Grep Glob` makes exactly those three tools available (an allow rule
// that names a path alone hides Grep and Glob from the tool list), and `--allowedTools Read(//<absolute path>/**)`
// (two slashes: from the root of the file system) lets Read, Grep and Glob work inside that folder and nowhere else.
// A file outside (an absolute path, `../`, a symlink in the folder that points out, `~/.npmrc`, `/etc/hosts`) was
// denied by Read, Grep and Glob; a file in the working folder and one in a folder of --add-dir were read by all three;
// a working folder reached through a symlink (/tmp on macOS) worked with the rule written either way.
//
// The code graph (codebase-memory-mcp, CBM), verified with the real CLI and CBM 0.13 (specs of 2026-12-18, "Prova del 18/12"):
// a `claude` that starts in a worktree starts the CBM server registered in the user's settings in that folder, and CBM's
// auto_index then writes a graph of the worktree that nobody deletes. So every run says --strict-mcp-config: only the servers
// of --mcp-config start, and without a graph none does (the agent reads with Read, Grep and Glob). With a graph, the one server
// is the factory's own (graph-server.ts), over HTTP on the loopback of the app, under CBM's usual name so that the tools keep
// theirs. It is confined to the graph of the run's job, which the app names: a call never names a project, and the tools that write
// are not offered. Its token is not an argument (`ps` shows arguments to every user of the computer): the header of the
// configuration says `${AXIBOARD_GRAPH_TOKEN}`, which the CLI expands from its environment (verified with claude 2.1.353 in
// --mcp-config given as a string), and the run's env carries the token (stage-run.ts). A judge is allowed the server's tools by name;
// a builder (bypassPermissions allows every tool) has the four that write denied too, which the server does not offer anyway.

import type { Launch } from '../shell-run';
import { GRAPH_TOOL_NAMES } from './graph-tools';

/** The code graph a run reads: the address of the factory's graph server. Its token is in the run's environment, under GRAPH_TOKEN_ENV. */
interface GraphAccess {
  url: string;
}

/** The environment variable that holds the token of a run's graph server; the CLI expands it in the header of the MCP configuration. */
const GRAPH_TOKEN_ENV = 'AXIBOARD_GRAPH_TOKEN';

/** One headless stage run. */
interface ClaudeStageSpec {
  mode: 'judge' | 'builder';
  cwd: string;
  prompt: string;
  model: string;
  effort?: string;
  /** The JSON schema of the structured answer, as JSON text. */
  jsonSchema: string;
  maxBudgetUsd: number;
  addDirs: string[];
  /** The code graph the run reads; none starts no MCP server at all. */
  graph?: GraphAccess | null;
  /** A builder in Claude Code's sandbox: the settings of it, as JSON text (claude-sandbox.ts). */
  sandbox?: string;
  /** A new builder conversation. */
  sessionId?: string;
  /** An earlier builder conversation to go on with (wins over sessionId). */
  resume?: string;
  env: NodeJS.ProcessEnv;
  launch: Launch | null;
  timeoutMs: number;
  logFile?: string;
  onKill?: (kill: () => void) => void;
  /** Hears of what the CLI prints as it comes (the stall watch of agent-run.ts). */
  onOutput?: (chunk: string) => void;
}

/** Where credentials live: a judge reads text written by anyone, so it may not read them (a Read rule covers Grep and Glob too). */
const CREDENTIAL_READS = [
  '~/.ssh/**',
  '~/.aws/**',
  '~/.config/gh/**',
  '~/.netrc',
  '~/.gnupg/**',
  '~/.claude/.credentials.json',
  '**/.env',
  '**/.env.*',
].map((path) => `Read(${path})`);

/** The Read rule of a folder: absolute (`//` is the root of the file system) and the whole tree under it. */
function folderRead(folder: string): string {
  const parts = folder.replaceAll('\\', '/').split('/').filter(Boolean);
  return `Read(//${parts.join('/')}/**)`;
}

const SERVER_NAME = 'codebase-memory-mcp';
const toolNames = (tools: string[]): string[] => tools.map((tool) => `mcp__${SERVER_NAME}__${tool}`);
/** What a judge may ask the graph: every tool the server offers (graph-tools.ts), all of them reading, all of them confined to the job's graph. */
const GRAPH_READ_TOOLS = toolNames(GRAPH_TOOL_NAMES);
/** What changes or deletes a graph: never, whatever a text a run reads says (the server does not offer them either). */
const GRAPH_WRITE_TOOLS = toolNames(['index_repository', 'delete_project', 'manage_adr', 'ingest_traces']);

/** The MCP flags: only the servers named here start, and without a graph that is none. */
function mcpFlags(graph: GraphAccess | null | undefined): string[] {
  if (!graph) return ['--strict-mcp-config'];
  const server = { type: 'http', url: graph.url, headers: { Authorization: `Bearer \${${GRAPH_TOKEN_ENV}}` } };
  return ['--strict-mcp-config', '--mcp-config', JSON.stringify({ mcpServers: { [SERVER_NAME]: server } })];
}

/** A judge's tools: the three that read, allowed only in its working folder and the folders it was given, and the graph's reading tools. */
function judgeMode(spec: ClaudeStageSpec): string[] {
  const reads = [...new Set([spec.cwd, ...spec.addDirs].map(folderRead)), ...(spec.graph ? GRAPH_READ_TOOLS : [])];
  return [
    '--permission-mode', 'dontAsk', '--tools', 'Read', 'Grep', 'Glob',
    '--allowedTools', ...reads, '--disallowedTools', ...CREDENTIAL_READS, '--permission-prompts', 'none',
  ];
}

const BUILDER_DENIED = ['Bash(git push:*)', 'Bash(gh:*)', 'Bash(git remote:*)'];

/** What a sandboxed builder uses besides its writes: nothing is asked in a headless run, so what is not named here is refused. */
const SANDBOXED_TOOLS = ['Bash', 'Read', 'Grep', 'Glob', 'Skill', 'Agent', 'TodoWrite', 'WebFetch', 'WebSearch'];

/**
 * A builder in the sandbox. The sandbox holds the commands only, so the file tools are held by the rule of their own: they write in
 * the worktree and nowhere else (dontAsk refuses the rest; bypassPermissions would let them write anywhere). The settings of the
 * user are left out, because their lists would be added to these: a `denyRead` meant for something else stops every command.
 */
function sandboxedMode(spec: ClaudeStageSpec, sandbox: string): string[] {
  const writes = folderRead(spec.cwd).replace(/^Read/, 'Edit');
  const home = CREDENTIAL_READS.filter((rule) => rule.startsWith('Read(~/'));
  return [
    '--permission-mode', 'dontAsk', '--allowedTools', ...SANDBOXED_TOOLS, writes, ...(spec.graph ? GRAPH_READ_TOOLS : []),
    '--disallowedTools', ...BUILDER_DENIED, ...home, ...(spec.graph ? GRAPH_WRITE_TOOLS : []), '--setting-sources', 'project,local', '--settings', sandbox,
  ];
}

/** A builder edits and runs commands: it may not push, and it may not change or delete a code graph. */
function builderMode(spec: ClaudeStageSpec): string[] {
  if (spec.sandbox !== undefined) return sandboxedMode(spec, spec.sandbox);
  return ['--permission-mode', 'bypassPermissions', '--disallowedTools', ...BUILDER_DENIED, ...(spec.graph ? GRAPH_WRITE_TOOLS : [])];
}

/** The conversation flags of a builder: resume an earlier one, or start one with an id. */
function builderSession(spec: ClaudeStageSpec): string[] {
  if (spec.resume) return ['--resume', spec.resume];
  return spec.sessionId ? ['--session-id', spec.sessionId] : [];
}

function claudeArgs(spec: ClaudeStageSpec): string[] {
  const judge = spec.mode === 'judge';
  return [
    '-p', '--output-format', 'stream-json', '--verbose', '--model', spec.model,
    ...(spec.effort ? ['--effort', spec.effort] : []),
    ...(judge ? judgeMode(spec) : builderMode(spec)),
    '--json-schema', spec.jsonSchema, '--max-budget-usd', String(spec.maxBudgetUsd), ...mcpFlags(spec.graph),
    ...(judge ? ['--no-session-persistence'] : builderSession(spec)),
    ...spec.addDirs.flatMap((dir) => ['--add-dir', dir]),
  ];
}

export { GRAPH_TOKEN_ENV, claudeArgs };
export type { ClaudeStageSpec, GraphAccess };
