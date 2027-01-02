// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The line ends of a file, as an editor names them.
//
// Shared with the phone app: no DOM, no Node.

type LineEnds = 'lf' | 'crlf';

/** The kind most lines of `text` have: CRLF on a tie, LF with none. */
function lineEndsOf(text: string): LineEnds {
  const crlf = text.split('\r\n').length - 1;
  return crlf > 0 && crlf >= text.split('\n').length - 1 - crlf ? 'crlf' : 'lf';
}

/** `text` with every line ended in one way, a lone CR too. */
function withLineEnds(text: string, ends: LineEnds): string {
  return text.replaceAll(/\r\n?|\n/g, ends === 'crlf' ? '\r\n' : '\n');
}

export type { LineEnds };
export { lineEndsOf, withLineEnds };
