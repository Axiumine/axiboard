// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Whether the configurations of Codex and of OpenCode have a codebase-memory-mcp server: read, never written.
// Claude Code's is read by cbm-locator.ts, which also takes the binary that one runs.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as jsonc from 'jsonc-parser';
import { fieldsOf, isList } from '../common/unknown-values';

type ReadFile = (file: string, encoding: 'utf8') => string;

const SERVER_NAME = 'codebase-memory-mcp';

/** Codex's user config: $CODEX_HOME/config.toml, or ~/.codex/config.toml. */
function codexConfigPath({ env = process.env, home = os.homedir() }: { env?: NodeJS.ProcessEnv; home?: string } = {}) {
  return path.join(env.CODEX_HOME || path.join(home, '.codex'), 'config.toml');
}

// Each begins a line, after the blanks TOML knows (tab and space), which do not leave it: so the search is linear in a config of any size.
const CODEX_SERVER_TABLE = /^[\t ]*\[mcp_servers\./gm;
const CODEX_CBM_COMMAND = /^[\t ]*command\s*=\s*"[^"]*codebase-memory-mcp(?:\.exe)?"/gm;

/** Where the keys of each server table of a Codex config are: from the `]` that closes its name to the next `[`. */
function codexServerTables(text: string): [from: number, to: number][] {
  const tables: [from: number, to: number][] = [];
  let close = -1;
  for (const table of text.matchAll(CODEX_SERVER_TABLE)) {
    const name = table.index + table[0].length;
    // A `]` after this name too closed the table before: its keys are listed.
    if (close >= name) continue;
    close = text.indexOf(']', name);
    if (close < 0) break;
    const open = text.indexOf('[', close);
    if (close > name) tables.push([close, open < 0 ? text.length : open]);
  }
  return tables;
}

/** Whether a server table of any name has CBM's binary as its command. */
function codexTableRunsCbm(text: string): boolean {
  const commands = [...text.matchAll(CODEX_CBM_COMMAND)].map((command) => command.index);
  return commands.length > 0 && codexServerTables(text).some(([from, to]) => commands.some((at) => at > from && at < to));
}

/** Whether Codex has a codebase-memory-mcp server in its config ([mcp_servers.<name>] with CBM's command). */
function codexRegistered({ configPath = codexConfigPath(), readFile = fs.readFileSync }: { configPath?: string; readFile?: ReadFile } = {}) {
  let text: string;
  try {
    text = readFile(configPath, 'utf8');
  } catch {
    return false;
  }
  if (new RegExp(`^\\s*\\[mcp_servers\\.(?:"${SERVER_NAME}"|${SERVER_NAME})]`, 'm').test(text)) return true;
  // Another server name whose command is CBM's binary.
  return codexTableRunsCbm(text);
}

/** The system's folder of OpenCode's configuration. */
function opencodeSystemDir(platform: string, env: NodeJS.ProcessEnv): string {
  if (platform === 'darwin') return '/Library/Application Support/opencode';
  return platform === 'win32' ? path.join(env.ProgramData || 'C:\\ProgramData', 'opencode') : '/etc/opencode';
}

/** `dir` and every folder above it, up to the root. */
function foldersUp(dir: string): string[] {
  const above = path.dirname(dir);
  return above === dir ? [dir] : [dir, ...foldersUp(above)];
}

/**
 * The files OpenCode reads its configuration from, as its discovery does
 * (2.4.x, core/src/config/discovery.ts): the system's folder, the user's
 * (OPENCODE_CONFIG_DIR, else $XDG_CONFIG_HOME/opencode or ~/.config/opencode),
 * the file OPENCODE_CONFIG names and, with `folder`, opencode.json(c) and
 * .opencode/opencode.json(c) in it and in every folder above it, up to the root.
 * `env` is the app's, which may not be the one OpenCode runs with: with
 * OPENCODE_CONFIG_DIR set, the usual folder is read as well.
 */
function opencodeConfigFiles({ env = process.env, home = os.homedir(), platform = process.platform, folder = null }: { env?: NodeJS.ProcessEnv; home?: string; platform?: string; folder?: string | null } = {}) {
  const inFolder = (dir: string) => [path.join(dir, 'opencode.json'), path.join(dir, 'opencode.jsonc')];
  const absolute = (value: unknown): string | null => (typeof value === 'string' && path.isAbsolute(value) ? value : null);
  const system = opencodeSystemDir(platform, env);
  const usual = path.join(absolute(env.XDG_CONFIG_HOME) || path.join(home, '.config'), 'opencode');
  const users = [...new Set([absolute(env.OPENCODE_CONFIG_DIR), usual].filter((dir): dir is string => Boolean(dir)))];
  const files = [...inFolder(system), ...users.flatMap((user) => [path.join(user, 'config.json'), ...inFolder(user)])];
  const named = absolute(env.OPENCODE_CONFIG);
  if (named) files.push(named);
  const above = folder ? foldersUp(path.resolve(folder)) : [];
  files.push(...above.flatMap((dir) => [...inFolder(dir), ...inFolder(path.join(dir, '.opencode'))]));
  return files;
}

const CBM_BINARY = new RegExp(`^${SERVER_NAME}(\\.exe)?$`, 'i');

/** The words of a command: a list as it is, a text cut at its blanks. */
function commandWords(command: unknown): unknown[] {
  if (isList(command)) return command;
  return typeof command === 'string' ? command.split(/\s+/) : [];
}

/** Does a command (OpenCode's is a list) run CBM's binary? */
function runsCbm(command: unknown) {
  return commandWords(command).some((word) => typeof word === 'string' && CBM_BINARY.test(word.replace(/^.*[\\/]/s, '')));
}

/** A configuration's MCP servers, in OpenCode 1.x's form (mcp.<name>) and 2.x's (mcp.servers.<name>). */
function opencodeServers(config: unknown): Array<[string, unknown]> {
  const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
  const mcp = isObject(config) && isObject(config.mcp) ? config.mcp : null;
  if (!mcp) return [];
  return [...Object.entries(isObject(mcp.servers) ? mcp.servers : {}), ...Object.entries(mcp).filter(([name]) => name !== 'servers')];
}

/**
 * Whether OpenCode's configuration has a codebase-memory-mcp server: by its
 * name, or another name whose command is CBM's binary. The user's own (and
 * the system's), and with `folder` also the project's. A server the user
 * turned off counts: Axiboard never turns it on again. Read only; a file
 * that cannot be read or is not JSON (with comments) counts as none.
 */
function opencodeRegistered({ env = process.env, home = os.homedir(), readFile = fs.readFileSync, folder = null, platform = process.platform }: { env?: NodeJS.ProcessEnv; home?: string; readFile?: ReadFile; folder?: string | null; platform?: string } = {}) {
  const texts: Array<string | null> = opencodeConfigFiles({ env, home, platform, folder }).map((file) => {
    try {
      return readFile(file, 'utf8');
    } catch {
      return null;
    }
  });
  if (typeof env.OPENCODE_CONFIG_CONTENT === 'string') texts.push(env.OPENCODE_CONFIG_CONTENT);
  return texts.some((text) => {
    if (typeof text !== 'string') return false;
    const config: unknown = jsonc.parse(text, [], { allowTrailingComma: true });
    return opencodeServers(config).some(([name, server]) => name === SERVER_NAME || runsCbm(fieldsOf(server).command));
  });
}

export { SERVER_NAME, codexConfigPath, codexRegistered, opencodeRegistered };
