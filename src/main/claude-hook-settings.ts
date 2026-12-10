// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The hook that saves side questions' answers (btw-hook.ts), added to and taken
// out of Claude Code's user settings. The file is the user's: only our own hook
// changes in it, and a file that cannot be understood is left as it is.

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

// What tells our hook from the user's own.
const MARK = 'btw-hook.js';
const EVENT = 'SubagentStop';

export type HookState = { on: boolean; command?: string; error?: string };

type Hook = { type?: string; command?: unknown; timeout?: number };
type Group = { matcher?: string; hooks?: Hook[] };
type Settings = Record<string, unknown> & { hooks?: Record<string, unknown> };

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

/** For the shell, in double quotes: nothing in it is read as the shell's own. */
const quoted = (text: string): string => `"${text.replace(/[\\"$`]/g, '\\$&')}"`;

/** The hook's command: the app's own program run as Node, and nothing once the app is gone. */
export function sideAnswersCommand({ execPath, script, answersFile }: { execPath: string; script: string; answersFile: string }): string {
  return `if [ -x ${quoted(execPath)} ]; then ELECTRON_RUN_AS_NODE=1 ${quoted(execPath)} ${quoted(script)} ${quoted(answersFile)}; fi`;
}

const ours = (hook: Hook | null | undefined) => typeof hook?.command === 'string' && hook.command.includes(MARK);

function read(file: string): Settings {
  let text: string;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return {};
    throw err;
  }
  const settings: unknown = text.trim() ? JSON.parse(text) : {};
  const hooks = isObject(settings) ? settings.hooks : undefined;
  if (!isObject(settings) || (hooks !== undefined && (!isObject(hooks) || (hooks[EVENT] !== undefined && !Array.isArray(hooks[EVENT]))))) {
    throw new Error('its hooks are not in the form Claude Code uses');
  }
  return settings as Settings;
}

const groupsOf = (settings: Settings) => (settings.hooks?.[EVENT] || []) as Group[];

const stateOf = (settings: Settings): HookState => {
  const hook = groupsOf(settings).flatMap((group) => group?.hooks || []).find(ours);
  return hook ? { on: true, command: hook.command as string } : { on: false };
};

const failure = (file: string, err: unknown): HookState => ({ on: false, error: `${file} was not changed: ${(err as Error).message}` });

/** Whether the hook is there, and its command. */
export function sideAnswersHook(file: string): HookState {
  try { return stateOf(read(file)); } catch (err) { return failure(file, err); }
}

/** Write beside the file and give it the name once whole; a link stays a link. */
function write(file: string, settings: Settings): void {
  let target = file;
  let mode = 0o600;
  try {
    target = fs.realpathSync(file);
    mode = fs.statSync(target).mode & 0o777;
  } catch {
    fs.mkdirSync(path.dirname(file), { recursive: true });
  }
  const temporary = `${target}.${crypto.randomUUID()}`;
  try {
    fs.writeFileSync(temporary, `${JSON.stringify(settings, null, 2)}\n`, { mode });
    fs.chmodSync(temporary, mode);
    fs.renameSync(temporary, target);
  } catch (err) {
    try { fs.rmSync(temporary, { force: true }); } catch {}
    throw err;
  }
}

/** Add the hook with `command` (in place of one of ours already there), or take it out with null. */
export function setSideAnswersHook(file: string, command: string | null): HookState {
  try {
    const settings = read(file);
    if (stateOf(settings).command === (command ?? undefined)) return stateOf(settings);
    const groups = groupsOf(settings).flatMap((group) => {
      if (!group?.hooks?.some(ours)) return [group];
      const hooks = group.hooks.filter((hook) => !ours(hook));
      return hooks.length ? [{ ...group, hooks }] : [];
    });
    if (command) groups.push({ hooks: [{ type: 'command', command, timeout: 10 }] });
    const hooks = { ...settings.hooks, [EVENT]: groups };
    if (!groups.length) delete (hooks as Record<string, unknown>)[EVENT];
    const next: Settings = { ...settings, hooks };
    if (!Object.keys(hooks).length) delete next.hooks;
    write(file, next);
    return stateOf(next);
  } catch (err) {
    return failure(file, err);
  }
}
