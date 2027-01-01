// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A file of the user's that is read as text and written back: bytes nobody chose are never changed. An editor refuses
// one that is not UTF-8; a change the app makes itself goes through fileText, which writes every other byte as it was.
import { isUtf8 } from 'node:buffer';

/** Why a file that is not UTF-8 is not edited: its other characters show as marks, and a save would write the marks. */
export const NOT_UTF8 = 'This file is not UTF-8 text: saving it here would damage it';

export interface FileText {
  readonly text: string;
  /** New words as they go into `text`, so that they are written as UTF-8. */
  readonly into: (added: string) => string;
  /** The bytes of the text once changed: each one that was not changed is as it was. */
  readonly bytes: (changed: string) => Buffer;
}

const asItIs = (added: string): string => added;
const byteByByte = (added: string): string => Buffer.from(added, 'utf8').toString('latin1');

/** A file's bytes as text to change: UTF-8 as itself, anything else one character a byte (latin1). */
export function fileText(read: Buffer): FileText {
  const utf8 = isUtf8(read);
  const encoding = utf8 ? 'utf8' : 'latin1';
  return { text: read.toString(encoding), into: utf8 ? asItIs : byteByByte, bytes: (changed) => Buffer.from(changed, encoding) };
}
