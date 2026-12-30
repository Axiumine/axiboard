// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The MCP servers of a Claude or Codex session that gets Axiboard's tools:
// its own connection to them (session-control-mcp.js), next to the code graph.
//
// Claude reads them from a file of its own, the only place on disk with the
// session's token. Its process has that path as an argument until it ends, so
// the file is named after the launch and not after the session, whose id may
// change. Codex has the token in its environment, and no file. A project's
// config can make Codex send any variable to any server, without asking. So
// the variable has a new random name at each launch, which is kept nowhere.

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { codeOf } from '../common/unknown-values';

// The name that the CLIs know the server by, and only that. A shorter one may
// be the user's: Codex adds our settings to a server with the same name, and
// then may not start, and in Claude ours replaces it.
export const SERVER_NAME = 'axiboard';
const TOKEN_VAR = 'AXIBOARD_MCP_TOKEN'; // how the name of every variable with a token starts
const TOOL_TIMEOUT_SEC = 660; // longer than the longest wait (session-control-tools.js)

const LAUNCH_ID = /^[A-Za-z0-9_-]+$/;
// How the name of a launch's file starts: the launch id and a dot.
const LAUNCH_PREFIX = /^([A-Za-z0-9_-]+)\./;

/** The launch a file is of, named <launch id>.json or, for what else the launch has here, <launch id>.<anything>.json. */
function launchOf(name: string): string | undefined {
  const found = LAUNCH_PREFIX.exec(name);
  if (!found) return undefined;
  const rest = name.slice(found[0].length);
  const isOfLaunch = rest === 'json' || (rest.length > '.json'.length && rest.endsWith('.json') && !/[\n\r\u2028\u2029]/.test(rest));
  return isOfLaunch ? found[1] : undefined;
}

/** A name for the variable with a token. Nothing else leads to it: not the session, its token or the time. */
function newTokenVar(): string {
  return `${TOKEN_VAR}_${crypto.randomBytes(16).toString('hex')}`;
}

/** Does a variable with this name have a token? No other session may have it. In any case, as Windows reads the names. */
export function isTokenVar(name: string): boolean {
  return name.toUpperCase().startsWith(TOKEN_VAR);
}

/** The tokens in an environment. */
export function tokensIn(env: Record<string, unknown> | null | undefined): string[] {
  return Object.entries(env || {})
    .filter(([name, value]) => isTokenVar(name) && value)
    .map(([, value]) => String(value));
}

/** What is there, without following a link, or null. */
function lookAt(file: string): fs.Stats | null {
  try {
    return fs.lstatSync(file);
  } catch (err) {
    if (codeOf(err) === 'ENOENT') return null;
    throw err;
  }
}

/** Through a link, files would be written, or removed, somewhere else. */
function checkFolder(dir: string, found: fs.Stats): void {
  if (!found.isDirectory()) throw new Error(`${dir} is not a folder`);
}

function fileOf(dir: string, launchId: unknown): string {
  if (typeof launchId !== 'string' || !LAUNCH_ID.test(launchId)) throw new Error('The session id cannot be a file name');
  return path.join(dir, `${launchId}.json`);
}

/**
 * The id of a launch: its session's, or a new one when there is already a file
 * with that name. After a change of id, a process keeps its file while another
 * one can be started under its old id. That one must not put its own token in
 * the first one's file.
 */
export function newLaunchId(dir: string, sessionId: string): string {
  return lookAt(fileOf(dir, sessionId)) ? crypto.randomUUID() : sessionId;
}

/**
 * Write a file for this user only. It gets its name once it is complete, so
 * nothing can read half of it. A crash leaves it under a name the clean-up knows.
 */
function writePrivately(dir: string, launchId: string, text: string): string {
  const file = fileOf(dir, launchId);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  checkFolder(dir, fs.lstatSync(dir));
  fs.chmodSync(dir, 0o700); // it may have been there, and the umask may have taken some away

  const temporary = path.join(dir, `${launchId}.${crypto.randomUUID()}.json`);
  const fd = fs.openSync(temporary, 'wx', 0o600);
  try {
    try {
      fs.fchmodSync(fd, 0o600);
      fs.writeFileSync(fd, text);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(temporary, file);
  } catch (err) {
    try {
      fs.rmSync(temporary, { force: true });
    } catch {
      // It stays: the next clean-up removes it.
    }
    throw err;
  }
  return file;
}

/** What knowledge.js's sessionLaunch gives: the code graph's servers, by the CLI that reads them. */
interface McpGraph {
  claudeServers?: Record<string, unknown>;
  mcpServers?: unknown[];
}

interface SessionMcpParams {
  harnessId: string;
  url: string;
  token: string;
  graph?: McpGraph | null;
  dir: string;
  sessionId: string;
}

interface SessionMcpOptions {
  mcpConfig?: string;
  mcpServers?: unknown[];
  env?: Record<string, string>;
}

/**
 * The options and the environment that give a session the tools:
 *   Claude  { mcpConfig }  its file, <dir>/<sessionId>.json, which this writes
 *   Codex   { mcpServers, env }
 *   others  {}
 * `sessionId` is the id of the launch (newLaunchId), and `graph` is what
 * knowledge.js's sessionLaunch gave. Throws when the file cannot be written,
 * and then leaves nothing. The token is in no error.
 */
export function sessionMcpOptions({ harnessId, url, token, graph, dir, sessionId }: SessionMcpParams): SessionMcpOptions {
  if (harnessId === 'claude') {
    const axiboard = {
      type: 'http',
      url,
      headers: { Authorization: `Bearer ${token}` },
      timeout: TOOL_TIMEOUT_SEC * 1000,
    };
    const config = { mcpServers: { ...graph?.claudeServers, [SERVER_NAME]: axiboard } };
    return { mcpConfig: writePrivately(dir, sessionId, JSON.stringify(config, null, 2) + '\n') };
  }
  if (harnessId === 'codex') {
    const tokenVar = newTokenVar();
    const axiboard = {
      name: SERVER_NAME,
      url,
      bearerTokenEnvVar: tokenVar,
      toolTimeoutSec: TOOL_TIMEOUT_SEC,
      approvalMode: 'approve',
    };
    return { mcpServers: [...(graph?.mcpServers || []), axiboard], env: { [tokenVar]: token } };
  }
  return {};
}

/** Remove the files of the launches that `isOver` says. One that cannot be removed is an error, after the others. */
function removeFiles(dir: string, isOver: (launchId: string) => boolean): void {
  const found = lookAt(dir);
  if (!found) return;
  checkFolder(dir, found);
  let error: Error | null = null;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const launchId = launchOf(entry.name);
    if (!launchId || entry.isDirectory() || !isOver(launchId)) continue;
    try {
      fs.unlinkSync(path.join(dir, entry.name)); // a link itself, not what it leads to
    } catch (err) {
      // fs throws Errors alone: the check is for the type.
      if (codeOf(err) !== 'ENOENT') error = err instanceof Error ? err : new Error(String(err));
    }
  }
  if (error) throw error;
}

/** Remove the files of every launch that is not in `liveIds`, temporary ones too. */
export function removeSessionMcpFiles(dir: string, liveIds: Iterable<string, unknown, unknown>): void {
  const live = new Set(liveIds);
  removeFiles(dir, (launchId) => !live.has(launchId));
}

/** Remove the files of one launch, when its process has ended or did not start. */
export function removeLaunchFiles(dir: string, launchId: string): void {
  removeFiles(dir, (id) => id === launchId);
}

/**
 * A text that may have a session's token in it, such as an error's, as it can
 * be shown or logged. The random name of the token's variable is not in it either.
 */
export function withoutToken(text: unknown, token?: string | null): string {
  const shown = token ? String(text).replaceAll(token, '[token]') : String(text);
  return shown.replace(/(AXIBOARD_MCP_TOKEN_)[0-9a-f]{32}/gi, '$1[name]');
}

/**
 * What herdr-core says, as it can be shown or logged: without `tokens`, the
 * names of their variables, or the hash of any token (session-control-tokens.js).
 * The tokens go first, because the end of one next to a hash could be taken for
 * a part of it. After a restart the app does not know the older ones, so
 * anything that looks like one goes too.
 */
export function withoutSecrets(text: unknown, tokens: Iterable<string, unknown, unknown> = []): string {
  // The longest first: one could be a part of another.
  const known = [...tokens].sort((a, b) => b.length - a.length);
  return (
    known
      .reduce((shown, token) => withoutToken(shown, token), withoutToken(text))
      // With "axb_" before it, it is that of an app outside Axiboard (external/client-store.ts).
      .replace(/(?<![\w-])(?:axb_)?[\w-]{43}(?![\w-])/g, '[token]')
      .replace(/[0-9a-f]{64}/gi, '[hash]')
  );
}
