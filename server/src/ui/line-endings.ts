// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A textarea gives back lines that end in LF only: a file whose lines ended in CRLF keeps them when it is saved.

export const withLf = (text: string): string => text.replaceAll('\r\n', '\n');

/** `text`, as written in a textarea, with the line endings of `read`: CRLF when most of its lines had it. */
export function asRead(text: string, read: string): string {
  const crlf = (read.split('\r\n').length - 1) * 2 > read.split('\n').length - 1;
  return crlf ? withLf(text).replaceAll('\n', '\r\n') : text;
}
