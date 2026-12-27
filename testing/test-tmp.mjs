// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The temporary folder of one run of the tests. os.tmpdir() of the run and of the processes it starts is in it, and it
// goes when the run ends: what a test forgets to remove does not stay on the computer, where thousands of folders had
// used up a runner's /tmp. The name is short, as some tests put sockets in their folders.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export function ownTmp() {
  const folder = mkdtempSync(join(tmpdir(), 'ax-t-'));
  process.env.TMPDIR = folder;
  process.on('exit', () => {
    rmSync(folder, { recursive: true, force: true });
  });
  return folder;
}
