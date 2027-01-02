// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni

/** A file open in an editor: `leave` asks what to do with what was typed and not saved, and says whether it can close. */
export type OpenFile = { key: string; leave(): Promise<boolean> };

const open = new Set<OpenFile>();

/** The file is open until the function it returns is called. */
export function setFileOpen(file: OpenFile): () => void {
  open.add(file);
  return () => {
    open.delete(file);
  };
}

/** Whether every file open (or the one of `key`) can be left: at once when nothing is lost, else as the user says. */
export async function leaveFiles(key?: string): Promise<boolean> {
  for (const file of [...open]) if ((key === undefined || file.key === key) && !(await file.leave())) return false;
  return true;
}
