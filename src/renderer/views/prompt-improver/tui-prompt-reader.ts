// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The rows of an xterm terminal, for the reader of the prompt being typed in a
// CLI's own input box, which the terminal version shares
// (shared/src/tui-prompt-reader.ts).
import type { Row } from '../../../../shared/src/tui-prompt-reader';

/** The parts of an xterm Terminal rowsFromXterm reads. */
type Cell = { getWidth(): number; getChars(): string; isDim(): number | boolean; isBold(): number | boolean; isInverse(): number | boolean; isFgDefault(): boolean; getFgColor(): number };
type BufferLine = { length: number; getCell(x: number, cell?: unknown): Cell | undefined };
type Xterm = { rows: number; buffer?: { active?: { baseY: number; getLine(y: number): BufferLine | undefined; getNullCell?: () => unknown } } };

/** A cell at the end of a row; the second cell of a wide character has nothing of its own. */
function addCell(row: Row, c: Cell | undefined): void {
  if (!c || c.getWidth() === 0) return;
  row.chars.push(c.getChars() || ' ');
  row.dim.push(!!c.isDim());
  row.bold.push(!!c.isBold());
  row.inverse.push(!!c.isInverse());
  row.fg.push(c.isFgDefault() ? null : c.getFgColor());
}

/** A line of the buffer as a row, without the spaces at its end. `cell` is the one the line's cells are read into. */
function rowFromLine(line: BufferLine | undefined, cell: unknown): Row {
  const row: Row = { chars: [], dim: [], bold: [], inverse: [], fg: [] };
  if (line) for (let x = 0; x < line.length; x++) addCell(row, line.getCell(x, cell));
  while (row.chars.length && row.chars[row.chars.length - 1] === ' ') {
    row.chars.pop();
    row.dim.pop();
    row.bold.pop();
    row.inverse.pop();
    row.fg.pop();
  }
  return row;
}

/** Rows of the active buffer, the last `count` above the bottom of the screen. */
function rowsFromXterm(terminal: Partial<Xterm> | null | undefined, count = 60): Row[] {
  const buffer = terminal && terminal.buffer && terminal.buffer.active;
  if (!buffer) return [];
  const end = buffer.baseY + Number(terminal.rows);
  const rows: Row[] = [];
  const cell = buffer.getNullCell ? buffer.getNullCell() : undefined;
  for (let y = Math.max(0, end - count); y < end; y++) rows.push(rowFromLine(buffer.getLine(y), cell));
  return rows;
}

export type { Xterm };
export { rowsFromXterm };
export { readTuiPrompt, rowFromText, rowText, joinLines, clearKeys, typeKeys } from '../../../../shared/src/tui-prompt-reader';
