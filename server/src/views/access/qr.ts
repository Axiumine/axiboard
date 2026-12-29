// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A QR code drawn with half blocks: two rows of the code to one line of the terminal.
import qrcode from 'qrcode-generator';

/** Not colours of the theme: a camera reads a code only as dark ink on light paper, whatever the terminal's colours are. */
export const QR_INK = '#000000';
export const QR_PAPER = '#ffffff';

/** The character for the two modules of a cell, the upper and the lower one. */
const cell = (upper: boolean, lower: boolean): string => {
  if (upper) return lower ? '█' : '▀';
  return lower ? '▄' : ' ';
};

/** The lines of the QR code of `text`, with `margin` light modules around it. */
export function qrLines(text: string, margin = 2): string[] {
  // The lowest correction: a screen is clean, and every row counts in a terminal.
  const code = qrcode(0, 'L');
  code.addData(text);
  code.make();
  const size = code.getModuleCount();
  const dark = (row: number, column: number): boolean => row >= 0 && row < size && column >= 0 && column < size && code.isDark(row, column);
  const width = size + margin * 2;
  return Array.from({ length: Math.ceil(width / 2) }, (_, line) => Array.from({ length: width }, (__, column) => cell(dark(line * 2 - margin, column - margin), dark(line * 2 + 1 - margin, column - margin))).join(''));
}
