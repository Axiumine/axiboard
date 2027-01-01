// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A program's output as plain text: without the escape sequences, which would be drawn as text or change the screen.
import { stripVTControlCharacters } from 'node:util';

/** Also: a carriage return writes over its line, and no other control character is left but the tab and the new line. */
export function plainText(text: string): string {
  return stripVTControlCharacters(text)
    .split('\n')
    .map((line) => {
      let end = line.length;
      while (line[end - 1] === '\r') end -= 1;
      const written = line.slice(0, end);
      return written.slice(written.lastIndexOf('\r') + 1);
    })
    .join('\n')
    .replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, ''); // eslint-disable-line no-control-regex -- control characters are what it removes
}

/** Lines of a page whose words are others' (titles, commands, questions): each as plain text. */
export const plainLines = <T extends { readonly text: string }>(lines: readonly T[]): T[] => lines.map((line) => ({ ...line, text: plainText(line.text) }));
