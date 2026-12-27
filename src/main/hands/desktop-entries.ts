// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the programs of a Linux desktop say they are for: each has an entry for
// the menus, a file with its categories (the Desktop Entry Specification). A
// terminal that nobody listed by its name (never.ts) says there that it is one.

import fs from 'node:fs';
import path from 'node:path';
import { lastPartOf, lettersOf } from '../screen/names';

const END = '.desktop';

function foldersOf(env: NodeJS.ProcessEnv): string[] {
  const own = env.XDG_DATA_HOME || path.join(env.HOME ?? '/', '.local/share');
  const all = env.XDG_DATA_DIRS || '/usr/local/share:/usr/share';
  return [own, ...all.split(':'), path.join(own, 'flatpak/exports/share'), '/var/lib/flatpak/exports/share', '/var/lib/snapd/desktop'].map((folder) => path.join(folder, 'applications'));
}

/** Nothing for a folder that is not there, or a file that cannot be read: most of these folders are not on every computer. */
function orNothing<T>(read: () => T[]): T[] {
  try {
    return read();
  } catch {
    return [];
  }
}

/** The fields of the entry itself, which is the first part of the file: what comes after it is of its actions. */
function fieldsOf(text: string): Map<string, string> {
  const [, own = ''] = text.split(/^\[.*]$/m);
  return new Map(
    own.split('\n').flatMap((line) => {
      const at = line.indexOf('=');
      return at < 0 ? [] : [[line.slice(0, at).trim(), line.slice(at + 1).trim()] as const];
    }),
  );
}

/** The file a program is started from: the first word, which may be in quotes. */
const programOf = (exec: string): string => path.basename(exec.startsWith('"') ? exec.slice(1, exec.indexOf('"', 1)) : exec.split(' ', 1).join(''));

/** What each entry of a program says it is for, by the letters of the names it may be known by. */
function entriesOf(env: NodeJS.ProcessEnv): Map<string, string[][]> {
  const found = new Map<string, string[][]>();
  const files = foldersOf(env).flatMap((folder) =>
    orNothing(() => fs.readdirSync(folder, { recursive: true, encoding: 'utf8' }))
      .filter((file) => file.endsWith(END))
      .map((file) => path.join(folder, file)),
  );
  for (const file of files) {
    const fields = fieldsOf(orNothing(() => [fs.readFileSync(file, 'utf8')]).join(''));
    const categories = (fields.get('Categories') ?? '').split(';').filter(Boolean);
    const id = path.basename(file, END);
    const names = new Set([lettersOf(id), lastPartOf(id), lettersOf(fields.get('StartupWMClass') ?? ''), lettersOf(programOf(fields.get('Exec') ?? ''))]);
    for (const name of names) if (name) found.set(name, [...(found.get(name) ?? []), categories]);
  }
  return found;
}

/** Many programs have an entry more, for their own settings: only one that is nothing else is the settings of the system. */
const SETTINGS = 'Settings';

/** By the letters of its name, what a program says it is for; nothing for one that says none. They are read the first time it is asked. */
export function categoriesOfPrograms(env: NodeJS.ProcessEnv): (app: string) => readonly string[] {
  let read: Map<string, string[][]> | null = null;
  return (app) => {
    read ??= entriesOf(env);
    const entries = read.get(lettersOf(app)) ?? [];
    const isSettings = entries.every((categories) => categories.includes(SETTINGS));
    return entries.flat().filter((category) => isSettings || category !== SETTINGS);
  };
}
