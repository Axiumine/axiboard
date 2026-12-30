// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a session's terminal has where the CLI's prompt goes, which the session's state does not tell. A menu ("Update
// now", "Trust this folder?") takes the keys of a prompt as its answer, and what is there already goes with what is
// typed after it. The grey text a CLI suggests is not there: nobody wrote it (tui-prompt-reader.ts).
import { fieldsIn } from '../../../common/unknown-values';
import { readTuiPrompt, rowsFromXterm } from './tui-prompt-reader';

/** A terminal whose screen can be read (the page's xterm; not the stand-in of a window that has none). */
type Screen = NonNullable<Parameters<typeof rowsFromXterm>[0]>;
const isScreen = (terminal: object | undefined): terminal is Screen => typeof fieldsIn(terminal).rows === 'number';

interface Entry {
  session?: { type?: string | undefined };
  terminal?: object;
  shadow?: boolean;
}

/** 'none': something else is in its place. 'unread': this window has no screen to read, so nobody knows. */
type AtPrompt = 'empty' | 'draft' | 'none' | 'unread';

export function atPrompt(entry: Entry | null | undefined, cli: string): AtPrompt {
  const terminal = entry?.terminal;
  const rows = !entry?.shadow && isScreen(terminal) ? rowsFromXterm(terminal) : [];
  if (rows.length === 0) return 'unread';
  const read = readTuiPrompt(rows, cli);
  if (read.text !== '') return 'draft';
  return read.confident ? 'empty' : 'none';
}

/** Whether something else is there for sure. Never in a plain terminal, which has no box that could be missing. */
export function hidesPrompt(entry: Entry | null | undefined, cli: string): boolean {
  return entry?.session?.type !== 'terminal' && atPrompt(entry, cli) === 'none';
}
