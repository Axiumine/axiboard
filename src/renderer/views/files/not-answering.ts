// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Files tab's rows of files that do not answer (main's file-lookup.ts): that
// is not to say they are gone, so none is offered to be removed for it, and a
// click looks again before anything opens them.
import { alertOnTarget } from '../../ui/overlay-target';
import type { GroupModel, RowModel } from './FilesList';
import type { DraftAnswer } from '../../../common/ipc/files-answers';

/** A file with unsaved changes (main's file-drafts.ts, list-drafts). */
export type Draft = DraftAnswer;

export const fileBaseName = (filePath: string): string => filePath.split(/[\\/]/).pop() || filePath;

/** The file of a draft's row, and what its meta line says when the file is not there. The draft of a file that is gone still opens. */
export function unsavedFile({ filePath, updatedAt, exists, unreachable }: Draft): Pick<RowModel, 'file' | 'meta'> {
  const file = { filePath, filename: fileBaseName(filePath), displayPath: filePath, modified: updatedAt };
  if (unreachable) return { file: { ...file, exists: false, unreachable }, meta: 'Cannot be reached now · changes kept' };
  return { file: { ...file, exists: true }, ...(exists ? {} : { meta: 'File not found · changes kept' }) };
}

/** The same for the same drafts in the same state: the list is drawn again when this changes. */
export const draftsSignature = (drafts: readonly Draft[]): string => drafts.map((draft) => `${draft.filePath}\t${draft.exists}\t${draft.unreachable === true}`).join('\n');

interface Lists {
  /** Reads the lists again and draws them. */
  reload: () => Promise<unknown>;
  /** The groups as they are drawn now. */
  groups: () => readonly GroupModel[];
}

/**
 * Looks again at a row that did not answer, in `groupKey` or in any group: the
 * row as it is now. Null when the list has it no more, and, said to the user,
 * while the file still does not answer.
 */
export async function lookAgain(filePath: string, { reload, groups }: Lists, groupKey?: string): Promise<RowModel | null> {
  await reload();
  const row = groups()
    .filter((group) => groupKey === undefined || group.key === groupKey)
    .flatMap((group) => group.rows)
    .find((each) => each.file.filePath === filePath);
  if (!row?.file.unreachable) return row ?? null;
  alertOnTarget(`${fileBaseName(filePath)} cannot be reached now at\n${filePath}\n\nTry again in a moment.`);
  return null;
}
