// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The long texts quoted to an agent, one file each, `<data folder>/agent-asks/<id>.md`: kept as the copies of the
// conversations are (handoff/files.ts), for the user alone and out of every repository, and removed after a while.

import { createHandoffFiles } from '../handoff/files';

export const ASK_FILES_FOLDER = 'agent-asks';
/** How long a quoted text is kept. */
export const ASK_FILES_KEPT_MS = 30 * 24 * 60 * 60 * 1000;

export function createAskFiles(dataDir: string, now: () => number = Date.now) {
  const files = createHandoffFiles(dataDir, ASK_FILES_FOLDER);
  return {
    /** Where the text is now. The old ones go at each new one. */
    write(id: string, text: string): string {
      files.removeOlderThan(ASK_FILES_KEPT_MS, now());
      return files.write(id, text);
    },
  };
}

export type AskFiles = ReturnType<typeof createAskFiles>;
