// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// edited-file.ts — the save of a file edited from a diff, for Git's (git.ts) and Mercurial's (hg-edit.ts).

import fs from 'fs';

type SaveAnswer = { ok: true; version: string } | { ok: false; code: 'CHANGED'; error: string; version: string };

/** Write `content`; with `expectedVersion`, a file changed on disk since is left as it is and answers CHANGED. */
async function writeUnchanged(abs: string, content: string, expectedVersion: string | undefined, versionOf: (buffer: Uint8Array) => string): Promise<SaveAnswer> {
  if (expectedVersion) {
    const current = versionOf(await fs.promises.readFile(abs));
    if (current !== expectedVersion) return { ok: false, code: 'CHANGED', error: 'The file changed on disk after it was opened', version: current };
  }
  const buffer = Buffer.from(content, 'utf8');
  await fs.promises.writeFile(abs, buffer);
  return { ok: true, version: versionOf(buffer) };
}

export { writeUnchanged };
