// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A file of the computer's lists that did not answer there (`unreachable`: not
// gone), looked at again: the lists are read anew.
import type { FileEntry } from '@axiboard/shared/files-sections';
import type { OpenedFilesAnswer } from '@axiboard/shared/remote/dto-files';

/** `file` as the computer lists it now; as it was when the lists no longer hold it or could not be read. */
export async function listedAgain(file: FileEntry, reread: () => Promise<{ data?: OpenedFilesAnswer }>): Promise<FileEntry> {
  const { data } = await reread();
  const listed = [...(data?.opened ?? []), ...(data?.pinned ?? [])].find((each) => each.filePath === file.filePath);
  return listed ? { ...file, unreachable: false, ...listed } : file;
}
