// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The access from the phone and the data folder in the check of the installation. Neither says an address of the computer
// or where the folder is.
import fs from 'node:fs';
import path from 'node:path';
import { formatBytes } from '../../../shared/src/usage-chart';
import type { InstallationFinding } from '../../../shared/src/installation';
import type { Computer } from './commands';
import { dataFolderInShell, portCommand, roomCommand, withCommand, writableCommand } from './commands';
import type { PartCheck } from './service';

export interface PlaceDeps {
  computer: Computer;
  phoneAccess: () => { enabled: boolean; running: boolean; port: number; paired: number; error?: string | null };
  dataDir: string;
  freeBytesOf: (dir: string) => number;
}

/** Less than this and the database, the transcripts' index and an update may not fit. */
const LOW_ROOM_BYTES = 1024 ** 3;

function checkPhoneAccess({ computer, phoneAccess }: PlaceDeps): InstallationFinding {
  const { enabled, running, port, paired, error } = phoneAccess();
  if (!enabled) return { state: 'optional', text: 'Turned off. Turn it on to use Axiboard from your phone.' };
  if (running) return { state: 'ok', text: `It listens on port ${port}. Paired devices: ${paired}.` };
  if (error?.includes('already in use')) return { state: 'fix', text: `Port ${port} is taken by another program. Close it, or choose another port. This command says which one it is.`, command: portCommand(port, computer) };
  return { state: 'fix', text: `It is on, but it does not listen on port ${port}. The log says why.` };
}

/** Whether a file can be made in the folder: what the system says of its permissions is not enough on every disk. */
async function isWritable(dir: string): Promise<boolean> {
  const file = path.join(dir, `.check-${process.pid}`);
  try {
    await fs.promises.writeFile(file, '');
    await fs.promises.rm(file, { force: true });
    return true;
  } catch {
    return false;
  }
}

async function checkDataFolder({ computer, dataDir, freeBytesOf }: PlaceDeps): Promise<InstallationFinding> {
  const folder = dataFolderInShell(dataDir, computer);
  if (!(await isWritable(dataDir))) return { state: 'fix', text: 'Axiboard cannot write in it: nothing you change is kept.', command: writableCommand(folder, computer) };
  const free = freeBytesOf(dataDir);
  if (free >= LOW_ROOM_BYTES) return { state: 'ok', text: `Axiboard can write in it. Free on its disk: ${formatBytes(free)}.` };
  return withCommand({ state: 'fix', text: `Its disk is almost full: ${formatBytes(free)} left. Compact now, under Database, gives some back.` }, roomCommand(folder, computer));
}

export const placeParts = (deps: PlaceDeps): PartCheck[] => [
  { id: 'phone-access', label: 'Access from the phone', check: () => checkPhoneAccess(deps) },
  { id: 'data-folder', label: 'Data folder', check: () => checkDataFolder(deps) },
];
