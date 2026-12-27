// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Whether an input method would take what is typed on X11, and make another text
// of it: Chinese, Japanese and Korean are written that way. The two that the
// desktops have, ibus and fcitx, each bring a program that says it. It is asked
// only of one that runs: the question alone starts fcitx 5, which then ends the
// ibus of the user and takes its place. Where nobody can say, it may take them.

import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

/** How a program that was asked ended. 'missing': there is none. */
interface Answer {
  how: 'said' | 'failed' | 'missing' | 'late';
  text: string;
}

interface Desktop {
  env: NodeJS.ProcessEnv;
  /** The programs of the user that run, by name. */
  running: () => readonly string[];
  ask: (program: string, args: readonly string[]) => Promise<Answer>;
}

/** They answer in some hundredths of a second. */
const SOON_MS = 1000;

const IBUS = 'ibus-daemon';
const FCITX = { fcitx5: 'fcitx5-remote', fcitx: 'fcitx-remote' };
const FCITX_IS_OFF = ['0', '1'];
/** What each calls the engines that are no more than a keyboard. */
const IBUS_KEYBOARD = 'xkb:';
const FCITX_KEYBOARD = /^(fcitx-)?keyboard-/;

/** The variables that tell the programs which one to use, and the values that are one of those two, none, or stand for another variable. */
const NAMED_IN = ['GTK_IM_MODULE', 'QT_IM_MODULE'];
const KNOWN = new Set(['', 'ibus', 'fcitx', 'fcitx5', 'none', 'xim', 'local', 'simple', 'gtk-im-context-simple', 'compose', 'wayland']);

export const askProgram = (program: string, args: readonly string[], within = SOON_MS): Promise<Answer> =>
  new Promise((resolve) => {
    execFile(program, args, { timeout: within }, (err, text) => {
      if (!err) resolve({ how: 'said', text });
      else if (err.killed) resolve({ how: 'late', text: '' });
      else resolve({ how: err.code === 'ENOENT' ? 'missing' : 'failed', text: '' });
    });
  });

/** Of nobody else at this computer, whose input method is not the user's. */
export function ownPrograms(folder = '/proc', uid = process.getuid?.()): string[] {
  return fs
    .readdirSync(folder)
    .filter((name) => /^\d+$/.test(name))
    .flatMap((name) => {
      try {
        const program = path.join(folder, name);
        return fs.statSync(program).uid === uid ? [fs.readFileSync(path.join(program, 'comm'), 'utf8').trim()] : [];
      } catch {
        return [];
      }
    });
}

const takesWithIbus = async (ask: Desktop['ask']): Promise<boolean> => !(await ask('ibus', ['engine'])).text.startsWith(IBUS_KEYBOARD);

async function takesWithFcitx(ask: Desktop['ask'], program: string): Promise<boolean> {
  const { text } = await ask(program, []);
  // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- anchored at the start and repeats nothing: its time does not grow with the text
  return !FCITX_IS_OFF.includes(text.trim()) && !FCITX_KEYBOARD.test((await ask(program, ['-n'])).text);
}

function namesIn(env: NodeJS.ProcessEnv): string[] {
  const [, xim = ''] = /@im=([^@]*)/.exec(env.XMODIFIERS ?? '') ?? [];
  return [xim, ...NAMED_IN.map((name) => env[name] ?? '')].map((name) => name.trim().toLowerCase());
}

export async function isComposing({ env, running, ask }: Desktop): Promise<boolean> {
  if (namesIn(env).some((name) => !KNOWN.has(name))) return true;
  const programs = running();
  if (programs.includes(IBUS) && (await takesWithIbus(ask))) return true;
  for (const [name, program] of Object.entries(FCITX)) if (programs.includes(name) && (await takesWithFcitx(ask, program))) return true;
  return false;
}
