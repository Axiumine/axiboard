// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Keeping the computer awake, as Electron's powerSaveBlocker does for the desktop app (remote-boot.ts while phones can see
// a working session, factory-awake.ts while the factory works): here systemd-inhibit holds off the idle sleep for as long
// as the `cat` it runs reads. Its input closes when it is let go, and by itself when this program ends, however it ends.
// Where there is no systemd-inhibit, nothing is held.
import childProcess from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const PROGRAM = 'systemd-inhibit';
const ARGS = ['--what=idle', '--who=Axiboard Server', '--why=Sessions or the software factory are at work', '--mode=block', 'cat'];

const programPath = (): string | undefined =>
  (process.env['PATH'] ?? '')
    .split(path.delimiter)
    .filter(Boolean)
    .map((folder) => path.join(folder, PROGRAM))
    .find((file) => fs.existsSync(file));

/** Answers what lets go. */
function hold(): () => void {
  const program = programPath();
  if (program === undefined) return () => undefined;
  const child = childProcess.spawn(program, ARGS, { stdio: ['pipe', 'ignore', 'ignore'] });
  // One that cannot run, or a system that refuses: it ends at once, and there is nothing to hold or to say.
  child.on('error', () => undefined);
  child.stdin.on('error', () => undefined);
  return () => {
    child.stdin.end();
  };
}

function createBlocker() {
  const held = new Map<number, () => void>();
  let ids = 0;
  return {
    start: (): number => {
      ids += 1;
      held.set(ids, hold());
      return ids;
    },
    stop: (id: number): void => {
      held.get(id)?.();
      held.delete(id);
    },
    isStarted: (id: number): boolean => held.has(id),
  };
}

export const powerSaveBlocker = createBlocker();
