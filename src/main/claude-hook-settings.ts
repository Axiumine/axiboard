// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The hook that saves side questions' answers (btw-hook.ts), added to and taken
// out of Claude Code's user settings. The file is the user's: only our own hook
// changes in it, and a file that cannot be understood is left as it is.

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { codeOf, fieldsOf, messageOf, isList } from '../common/unknown-values';

// What tells our hook from the user's own.
const MARK = 'btw-hook.js';
const EVENT = 'SubagentStop';

export type HookState = { on: boolean; command?: string; error?: string };

type Settings = Record<string, unknown> & { hooks?: Record<string, unknown> };

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const NOT_CLAUDES = 'its hooks are not in the form Claude Code uses';

/** For the shell, in double quotes: nothing in it is read as the shell's own. */
const quoted = (text: string): string => `"${text.replace(/[\\"$`]/g, '\\$&')}"`;

/** The hook's command: the app's own program run as Node, and nothing once the app is gone. */
export function sideAnswersCommand({ execPath, script, answersFile }: { execPath: string; script: string; answersFile: string }): string {
  return `if [ -x ${quoted(execPath)} ]; then ELECTRON_RUN_AS_NODE=1 ${quoted(execPath)} ${quoted(script)} ${quoted(answersFile)}; fi`;
}

/** The command of one of our hooks; undefined for any other. */
function ourCommand(hook: unknown): string | undefined {
  const { command } = fieldsOf(hook);
  return typeof command === 'string' && command.includes(MARK) ? command : undefined;
}
const ours = (hook: unknown): boolean => ourCommand(hook) !== undefined;

function read(file: string): Settings {
  let text: string;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (err) {
    if (codeOf(err) === 'ENOENT') return {};
    throw err;
  }
  const settings: unknown = text.trim() ? JSON.parse(text) : {};
  const hooks = isObject(settings) ? settings.hooks : undefined;
  if (!isObject(settings) || (hooks !== undefined && (!isObject(hooks) || (hooks[EVENT] !== undefined && !Array.isArray(hooks[EVENT]))))) {
    throw new Error(NOT_CLAUDES);
  }
  return settings as Settings;
}

function groupsOf(settings: Settings): unknown[] {
  const groups = settings.hooks?.[EVENT];
  return isList(groups) ? groups : [];
}

const stateOf = (settings: Settings): HookState => {
  const command = groupsOf(settings).flatMap((group) => fieldsOf(group).hooks || []).map(ourCommand).find((found) => found !== undefined);
  return command !== undefined ? { on: true, command } : { on: false };
};

/** A group without our hook: itself when it holds none, gone when it held nothing else. */
function withoutOurs(group: unknown): unknown[] {
  const held = fieldsOf(group).hooks;
  if (held === undefined || held === null) return [group];
  if (!isList(held)) throw new Error(NOT_CLAUDES);
  if (!held.some(ours)) return [group];
  const hooks = held.filter((hook) => !ours(hook));
  return hooks.length ? [{ ...fieldsOf(group), hooks }] : [];
}

const failure = (file: string, err: unknown): HookState => ({ on: false, error: `${file} was not changed: ${messageOf(err)}` });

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
    const groups = groupsOf(settings).flatMap(withoutOurs);
    if (command) groups.push({ hooks: [{ type: 'command', command, timeout: 10 }] });
    const hooks: Record<string, unknown> = { ...settings.hooks, [EVENT]: groups };
    if (!groups.length) delete hooks[EVENT];
    const next: Settings = { ...settings, hooks };
    if (!Object.keys(hooks).length) delete next.hooks;
    write(file, next);
    return stateOf(next);
  } catch (err) {
    return failure(file, err);
  }
}
