// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a Claude session that another session started (sessionOptions.launch)
// gets in --settings. It starts exactly as the user's own session in the same
// folder: the same settings, project files and environment. Only the app's own
// hooks may be added to it: the Crew command guard (agent-guard.js), when
// "Hold dangerous commands in Claude sessions started by sessions" is on. Its
// hook reads the rules from a file at each command, so that a change of them
// reaches the sessions already running.

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { DEFAULT_RULES } from './agent-forbid';
import { guardScript } from './app-paths';

/** The hooks object of a Claude settings file (event name to its matcher entries). */
export type SettingsHooks = Record<string, unknown>;

// Run by the app's own program as Node, from inside the app's archive too.
const GUARD_SCRIPT = guardScript();

const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);

/**
 * The --settings object of a Claude session that another one started: only
 * `hooks`, which Claude runs along with the user's own. null without any.
 */
export function launchedClaudeSettings(hooks: unknown = null): { hooks: SettingsHooks } | null {
  return isObject(hooks) && Object.keys(hooks).length ? { hooks } : null;
}

/** For the shell, in double quotes: nothing in it is read as the shell's own. */
const quoted = (text: unknown): string => `"${String(text).replace(/[\\"$`]/g, '\\$&')}"`;

/** For PowerShell, in single quotes, where only a quote (straight or curly) is special: doubled. */
const psQuoted = (text: unknown): string => `'${String(text).replace(/['\u2018-\u201b]/g, '$&$&')}'`;

/**
 * The hook's command. On Windows it is PowerShell's: Claude Code runs a hook in
 * Git Bash there only when it is installed, and without it the POSIX line fails
 * and the command goes through. The pipes carry the event in, and make
 * PowerShell wait for the app, which is not a console program.
 */
function guardHook(files: string[], platform: NodeJS.Platform): Record<string, string> {
  if (platform !== 'win32') return { type: 'command', command: `ELECTRON_RUN_AS_NODE=1 ${files.map(quoted).join(' ')}` };
  const command = `$env:ELECTRON_RUN_AS_NODE='1'; $input | & ${files.map(psQuoted).join(' ')} | Write-Output; exit $LASTEXITCODE`;
  return { type: 'command', shell: 'powershell', command };
}

/** The guard's hook: every shell command goes to agent-guard.js, which reads the rules of `rulesFile`. */
export function guardHooks(rulesFile: string, execPath: string = process.execPath, platform: NodeJS.Platform = process.platform): SettingsHooks {
  const hook = guardHook([execPath, GUARD_SCRIPT, rulesFile], platform);
  return { PreToolUse: [{ matcher: 'Bash|PowerShell', hooks: [hook] }] };
}

/** Write `text` for this user only. It gets its name once it is complete; nothing is written when the file already holds it. */
function writeWhole(file: string, text: string): void {
  if (readOrNull(file) === text) return;
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const temporary = `${file}.${crypto.randomUUID()}`;
  try {
    fs.writeFileSync(temporary, text, { mode: 0o600 });
    fs.renameSync(temporary, file);
  } catch (err) {
    try {
      fs.rmSync(temporary, { force: true });
    } catch {
      // A temporary file that stays is read by nothing.
    }
    throw err;
  }
}

/**
 * What --settings is given. On Windows it is a file beside the rules: on a
 * command line, cmd reads the `|` and `&` of the JSON again in an npm .cmd shim,
 * and Windows PowerShell drops its double quotes. The `+` in its name keeps it
 * out of the clean-up of the sessions' own files (session-mcp-config.ts).
 */
export function settingsArgument(rulesFile: string, settings: unknown, platform: NodeJS.Platform = process.platform): unknown {
  if (platform !== 'win32') return settings;
  const file = path.join(path.dirname(rulesFile), 'guard+settings.json');
  writeWhole(file, JSON.stringify(settings));
  return file;
}

/** The rules the guard holds commands by: the setting's, or the built-in list when it is empty. */
const guardRules = (forbid: unknown): string => (typeof forbid === 'string' && forbid.trim() ? forbid : DEFAULT_RULES);

const readOrNull = (file: string): string | null => {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
};

/** Write the rules file, whole: a hook never reads half of it. */
export function writeGuardRules(file: string, forbid: unknown): void {
  writeWhole(file, guardRules(forbid));
}

/** The rules changed: the file follows them once a guarded session has made it, and is not made here. */
export function followGuardRules(file: string, forbid: unknown): void {
  if (fs.existsSync(file)) writeGuardRules(file, forbid);
}
