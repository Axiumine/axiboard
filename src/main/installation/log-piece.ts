// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The log of the app, read from its end a piece at a time, for a paired device. A piece begins at the start of a line. The
// app writes no secret in its log; what looks like one is masked all the same, as the words of an error may carry it.
import fs from 'fs';
import type { ComputerLogPiece } from '../../../shared/src/remote/dto-computer';
import { redact } from '../activity/redact';

const PIECE_BYTES = 64 * 1024;
/** More of a line than this says nothing more: an answer of a server, whole. */
const LINE_CHARS = 2000;
const NEW_LINE = 0x0a;

const shown = (line: string): string => redact(line.length > LINE_CHARS ? `${line.slice(0, LINE_CHARS)}…` : line);

/** Where the first whole line of the piece begins; its very start when it holds no more than the end of one line. */
function firstLine(piece: Buffer): number {
  const end = piece.indexOf(NEW_LINE);
  return end === piece.length - 1 ? 0 : end + 1;
}

/** What the log says before the byte `before`, or at its end without it. `from` is where the piece begins: 0 when nothing is before it. */
export async function readLogPiece(file: string, before = Infinity, most = PIECE_BYTES): Promise<ComputerLogPiece> {
  const handle = await fs.promises.open(file, 'r').catch(() => null);
  if (!handle) return { text: '', from: 0 }; // nothing was written yet
  try {
    const to = Math.min(before, (await handle.stat()).size);
    const start = Math.max(0, to - most);
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(to - start), 0, to - start, start);
    const piece = buffer.subarray(0, bytesRead);
    const cut = start === 0 ? 0 : firstLine(piece);
    return { text: piece.subarray(cut).toString('utf8').split('\n').map(shown).join('\n'), from: start + cut };
  } finally {
    await handle.close();
  }
}
