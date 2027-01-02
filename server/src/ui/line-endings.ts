// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A textarea gives back lines that end in LF only: a text whose lines ended otherwise keeps its ends when it goes back.
import { detectEol } from '@axiboard/shared/editor-text';

export const withLf = (text: string): string => text.replaceAll(/\r\n?/g, '\n');

/** `text`, as written in a textarea, with the line endings of `read`: CRLF when most of its lines had it. */
export const asRead = (text: string, read: string): string => (detectEol(read) === '\r\n' ? withLf(text).replaceAll('\n', '\r\n') : text);

/** What a textarea over `held` has written: `held` itself while only the line ends differ, else `text` with its line ends. */
export const asTyped = (text: string, held: string): string => (withLf(text) === withLf(held) ? held : asRead(text, held));

/** Whether a text has more than one kind of line end. */
export const isMixed = (text: string): boolean => new Set(text.match(/\r\n|\r|\n/g)).size > 1;

/**
 * Whether the file still says `held`, what was last read from it or written to it. A file with more than one kind of
 * line end keeps its own under a save (src/main/text-line-ends.ts), so there the ends do not count.
 */
export const isHeld = (disk: string, held: string): boolean => disk === held || (isMixed(disk) && withLf(disk) === withLf(held));
