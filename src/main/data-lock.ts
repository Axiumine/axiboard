// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The desktop app and Axiboard Server never have the same data folder open together: each writes a file with its process id
// in <data folder>/running/, and looks for the files of others. A file whose process is gone is taken away. Two desktop apps
// are left to Electron's single-instance lock, as before. A server also looks for that lock of Electron's, which a desktop
// app from before these files is the only one to leave.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export type DataOwner = 'desktop' | 'server';

export interface DataHolder {
  pid: number;
  app: DataOwner;
  /** Electron's lock it was found by, when that was all it left. */
  lock?: string;
}

/** Who asks: its environment and home folder say where a desktop app keeps its profile. */
export interface Host {
  env: NodeJS.ProcessEnv;
  home: string;
}

export type DataClaim = { held: DataHolder } | { held: null; release: () => void };

interface Record extends DataHolder {
  /** When the process started, so that another one that got its id later is not taken for it; null where the system does not say. */
  start: string | null;
}

/** The data folder, as db.ts names it. */
export function dataFolder(env: NodeJS.ProcessEnv = process.env, home: string = os.homedir()): string {
  return env.AXIBOARD_DATA_DIR ? path.resolve(env.AXIBOARD_DATA_DIR) : path.join(home, '.axiboard');
}

/** Field 22 of /proc/<pid>/stat, counted after the name, which may hold anything. */
function startOf(pid: number): string | null {
  try {
    const stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
    return stat.slice(stat.lastIndexOf(')') + 2).split(' ')[19] ?? null;
  } catch {
    return null;
  }
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    // Another user's process: it is there.
    return (err as NodeJS.ErrnoException).code === 'EPERM';
  }
}

function read(file: string): Record | null {
  try {
    const found = JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<Record> | null;
    const { pid, app, start = null } = found ?? {};
    // 0 and the negative ids name groups of processes to kill(2).
    if (typeof pid !== 'number' || !Number.isInteger(pid) || pid <= 0 || (app !== 'desktop' && app !== 'server')) return null;
    return { pid, app, start };
  } catch {
    return null;
  }
}

function stillRuns({ pid, start }: Record): boolean {
  return isAlive(pid) && (start === null || start === startOf(pid));
}

/** The others that have the folder; the files of those that are gone are taken away. */
function others(folder: string, own: string): DataHolder[] {
  const found: DataHolder[] = [];
  for (const name of fs.readdirSync(folder)) {
    if (!name.endsWith('.json') || name === own) continue;
    const file = path.join(folder, name);
    const record = read(file);
    if (record && stillRuns(record)) found.push({ pid: record.pid, app: record.app });
    else fs.rmSync(file, { force: true });
  }
  return found;
}

/** Where a desktop app with this data folder keeps Electron's single-instance lock (app-paths.ts, applyDataDir). */
function electronLocks(data: string, { env, home }: Host): string[] {
  const own = path.join(data, 'electron', 'SingletonLock');
  if (data !== path.join(home, '.axiboard')) return [own];
  // Its own profile folder, named after the product, or the package when run from the sources.
  const config = env.XDG_CONFIG_HOME || path.join(home, '.config');
  return [own, ...['Axiboard', 'axiboard'].map((name) => path.join(config, name, 'SingletonLock'))];
}

/** Whether the process may be the app: one that got a dead app's id is told by its command line, where the system has it. */
function mayBeApp(pid: number): boolean {
  try {
    return /axiboard|electron/i.test(fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8'));
  } catch {
    return true;
  }
}

/** Who holds Electron's lock, a link to "<computer>-<process id>", when it is still held. */
function electronHolder(lock: string): DataHolder | null {
  let target: string;
  try {
    target = fs.readlinkSync(lock);
  } catch {
    return null;
  }
  const dash = target.lastIndexOf('-');
  const pid = Number(target.slice(dash + 1));
  if (!Number.isInteger(pid) || pid <= 0) return null;
  // Another computer's process cannot be asked about: Electron, too, takes its lock as held.
  const held = target.slice(0, dash) !== os.hostname() || (isAlive(pid) && mayBeApp(pid));
  return held ? { pid, app: 'desktop', lock } : null;
}

/** Takes the data folder for this process, unless a program it cannot share it with has it. */
export function claimDataFolder(data: string, app: DataOwner, pid: number = process.pid, host: Host = { env: process.env, home: os.homedir() }): DataClaim {
  const folder = path.join(data, 'running');
  fs.mkdirSync(folder, { recursive: true });
  const name = `${pid}.json`;
  const own = path.join(folder, name);
  // Written beside and renamed: another program never reads half a file.
  fs.writeFileSync(`${own}.new`, JSON.stringify({ pid, app, start: startOf(pid) }));
  fs.renameSync(`${own}.new`, own);
  const release = (): void => {
    fs.rmSync(own, { force: true });
  };
  // Its own file first, then the others': of two that start together, neither goes on unseen.
  let held: DataHolder | null | undefined = others(folder, name).find((other) => app === 'server' || other.app === 'server');
  if (!held && app === 'server')
    held = electronLocks(data, host)
      .map(electronHolder)
      .find((holder) => holder !== null);
  if (!held) return { held: null, release };
  release();
  return { held };
}

export function heldMessage({ pid, app, lock }: DataHolder, data: string): string {
  const who = app === 'server' ? 'Axiboard Server' : 'The Axiboard app';
  const said = `${who} (process ${pid}) is using the data folder ${data}. Close it first, or give this one a folder of its own with AXIBOARD_DATA_DIR.`;
  return lock === undefined ? said : `${said} If it is not running, delete ${lock}.`;
}

/** Takes the data folder until this process ends. Gives back who has it, in words, when it is not free. */
export function holdDataFolder(app: DataOwner): string | null {
  const data = dataFolder();
  const claim = claimDataFolder(data, app);
  if (claim.held) return heldMessage(claim.held, data);
  process.on('exit', claim.release);
  return null;
}
