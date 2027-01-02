// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a saved document would lose. The parts of the file as it was opened and as it would be written are compared, and what
// the user's changes do not explain is a loss; each format says what its parts are and what explains them. Any doubt is a
// loss: then only a copy is written, never over the original.
import type { DocumentChange } from '../../../shared/src/document-protocol';
import { docxLosses } from './docx-losses';
import { pdfLosses } from './pdf-losses';

export interface LossContext {
  changes: readonly DocumentChange[];
  password?: string | undefined;
}

/** The losses of writing `after` where `before` was read, in words for the user; none: an empty list. */
export type LossCheck = (before: Uint8Array, after: Uint8Array, context: LossContext) => Promise<string[]>;

// By the file's extension. An editor of another format adds its line here.
const CHECKS: Readonly<Record<string, LossCheck>> = { '.pdf': pdfLosses, '.docx': docxLosses, '.docm': docxLosses, '.dotx': docxLosses };

export async function lossesOf(extension: string, before: Uint8Array, after: Uint8Array, context: LossContext): Promise<string[]> {
  const check = CHECKS[extension.toLowerCase()];
  if (!check) return ['Axiboard cannot check what this kind of file would lose'];
  try {
    return await check(before, after, context);
  } catch {
    return ['Axiboard could not check what the file would lose'];
  }
}
