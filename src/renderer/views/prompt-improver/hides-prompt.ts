// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Whether a session's terminal has something else where the CLI's prompt goes: a menu ("Update now", "Trust this
// folder?") takes the keys of a prompt as its answer, and the session's state does not tell. Not known, so no, for
// a session whose terminal is in another window.
import { fieldsIn } from '../../../common/unknown-values';
import { readTuiPrompt, rowsFromXterm } from './tui-prompt-reader';

/** A terminal whose screen can be read (the page's xterm; not the stand-in of a window that has none). */
type Screen = NonNullable<Parameters<typeof rowsFromXterm>[0]>;
const isScreen = (terminal: object | undefined): terminal is Screen => typeof fieldsIn(terminal).rows === 'number';

export function hidesPrompt(entry: { terminal?: object; shadow?: boolean } | null | undefined, cli: string): boolean {
  const terminal = entry?.terminal;
  const rows = !entry?.shadow && isScreen(terminal) ? rowsFromXterm(terminal) : [];
  if (rows.length === 0) return false;
  const read = readTuiPrompt(rows, cli);
  return !read.confident && read.text === '';
}
