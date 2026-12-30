// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Earlier versions could add a SubagentStop hook to Claude Code's user settings, to save the answers of side
// questions. The app no longer does: at its start it takes that hook out. The file is the user's: only our own hook
// changes in it, and a file that cannot be read or understood is left as it is.

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { codeOf, fieldsOf, isList } from '../common/unknown-values';

// What tells our hook from the user's own.
const MARK = 'btw-hook.js';
const EVENT = 'SubagentStop';

type Settings = Record<string, unknown> & { hooks?: Record<string, unknown> };

const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
const NOT_CLAUDES = 'its hooks are not in the form Claude Code uses';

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
  return settings;
}

function groupsOf(settings: Settings): unknown[] {
  const groups = settings.hooks?.[EVENT];
  return isList(groups) ? groups : [];
}

const hasOurs = (settings: Settings): boolean =>
  groupsOf(settings)
    .flatMap((group) => fieldsOf(group).hooks || [])
    .some(ours);

/** A group without our hook: itself when it holds none, gone when it held nothing else. */
function withoutOurs(group: unknown): unknown[] {
  const held = fieldsOf(group).hooks;
  if (held === undefined || held === null) return [group];
  if (!isList(held)) throw new Error(NOT_CLAUDES);
  if (!held.some(ours)) return [group];
  const hooks = held.filter((hook) => !ours(hook));
  return hooks.length ? [{ ...fieldsOf(group), hooks }] : [];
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
    try {
      fs.rmSync(temporary, { force: true });
    } catch {
      /* the first error is the one to tell */
    }
    throw err;
  }
}

/** Takes our hook out of a settings file; the file is written only when the hook is there. */
function removeFrom(file: string): void {
  const settings = read(file);
  if (!hasOurs(settings)) return;
  const groups = groupsOf(settings).flatMap(withoutOurs);
  // Our event keeps its place among the others while a group is left in it, and goes with its last one.
  const kept = Object.entries({ ...settings.hooks, [EVENT]: groups }).filter(([event]) => event !== EVENT || groups.length > 0);
  const next: Settings = { ...settings, hooks: Object.fromEntries(kept) };
  if (!kept.length) delete next.hooks;
  write(file, next);
}

/**
 * Takes the hook out of each account's settings. Only an installed app does it: one run from its source, or a test
 * package, must not change what the installed one uses. A file that fails is left, and the others are still done.
 */
export function removeSideAnswersHooks({ installed, files }: { installed: boolean; files: () => string[] }): void {
  if (!installed) return;
  try {
    for (const file of files()) {
      try {
        removeFrom(file);
      } catch {
        /* one that cannot be read or understood stays as it is */
      }
    }
  } catch {
    /* no accounts to read: the start goes on */
  }
}
