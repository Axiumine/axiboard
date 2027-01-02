// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The screen of a session, drawn from what its terminal was written, for what reads a CLI's prompt where no window has it
// (src/main/app/screenless-prompt.ts): a headless xterm of the terminal's size, read as the desktop reads its own. The
// screen stays in memory, and the terminal says nothing of it: its messages would reach the interface's screen.
import type { Row } from '@axiboard/shared/tui-prompt-reader';
import { rowsFromXterm } from '@axiboard/shared/xterm-rows';
import headless from './xterm-headless.cjs';

/** As many as the desktop's reader takes (renderer/views/prompt-improver). */
const ROWS_READ = 60;

export async function screenRows(replay: string, cols: number, rows: number): Promise<Row[]> {
  // allowProposedApi: reading the buffer asks for it.
  const terminal = new headless.Terminal({ cols, rows, scrollback: ROWS_READ, allowProposedApi: true, logLevel: 'off' });
  try {
    await new Promise<void>((drawn) => {
      terminal.write(replay, drawn);
    });
    return rowsFromXterm(terminal, ROWS_READ);
  } finally {
    terminal.dispose();
  }
}
