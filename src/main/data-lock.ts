// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The desktop app and Axiboard Server never have the same data folder open together: each writes a file with its process id
// in <data folder>/running/, and looks for the files of others. A file whose process is gone is taken away. Two desktop apps
// are left to Electron's single-instance lock, as before. A server also looks for that lock of Electron's, which a desktop
// app from before these files is the only one to leave.
//
// A data folder may be shared by containers, or with their computer: each has its own process ids, so a file also says
// where its program runs. One that runs somewhere else cannot be asked about: it renews its file every second, and the
// program that finds it waits to see whether it does. A file nobody renews is taken away, so a killed container does not
// lock its volume.
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { codeOf } from '../common/unknown-values';

export type DataOwner = 'desktop' | 'server';

export interface DataHolder {
  pid: number;
  app: DataOwner;
  /** Electron's lock it was found by, when that was all it left. */
  lock?: string;
  /** The computer or container it runs on, when not this one. */
  elsewhere?: string;
}

/** Where process ids mean something: a computer since its last start, or a container. */
export interface Instance {
  host: string;
  boot: string | null;
  /** The namespace of the process ids, as Linux names it. */
  pids: string | null;
}

/** Who asks: its environment and home folder say where a desktop app keeps its profile. */
export interface Host {
  env: NodeJS.ProcessEnv;
  home: string;
  here?: Instance;
  /** How often a file is renewed, and how long one of elsewhere is watched. */
  beatMs?: number;
  watchMs?: number;
}

const BEAT_MS = 1000;
/** Longer than a program may be too busy to renew its file, as while it brings an old database up to date. */
const WATCH_MS = 15_000;

export type DataClaim = { held: DataHolder } | { held: null; release: () => void };

interface Record extends Instance {
  pid: number;
  app: DataOwner;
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
    return codeOf(err) === 'EPERM';
  }
}

function textOf(read: () => string): string | null {
  try {
    return read().trim();
  } catch {
    return null;
  }
}

function instanceHere(): Instance {
  return { host: os.hostname(), boot: textOf(() => fs.readFileSync('/proc/sys/kernel/random/boot_id', 'utf8')), pids: textOf(() => fs.readlinkSync('/proc/self/ns/pid')) };
}

/** 0 and the negative ids name groups of processes to kill(2). */
const isPid = (pid: unknown): pid is number => typeof pid === 'number' && Number.isInteger(pid) && pid > 0;

function read(file: string): Record | null {
  try {
    const found = JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<Record> | null;
    if (!found || !isPid(found.pid) || (found.app !== 'desktop' && found.app !== 'server')) return null;
    // What a file does not say is said by nobody.
    return { start: null, host: '', boot: null, pids: null, ...found, pid: found.pid, app: found.app };
  } catch {
    return null;
  }
}

function stillRuns({ pid, start }: Record): boolean {
  return isAlive(pid) && (start === null || start === startOf(pid));
}

/** Whether its process ids are ours, its computer has started again since, or it cannot be asked from here. */
function whereOf(record: Record, here: Instance): 'here' | 'gone' | 'elsewhere' {
  if (record.host !== here.host) return 'elsewhere';
  if (record.boot !== here.boot) return 'gone';
  return record.pids === here.pids ? 'here' : 'elsewhere';
}

/** The file of this program, being claimed. */
interface Own {
  record: Record;
  file: string;
  beatMs: number;
  watchMs: number;
}

function write({ file, record }: Own): void {
  // Written beside and renamed: another program never reads half a file.
  fs.writeFileSync(`${file}.new`, JSON.stringify(record));
  fs.renameSync(`${file}.new`, file);
}

/** Says that this program still runs; puts its file back when somebody took it away. */
function renew(own: Own): void {
  try {
    const now = new Date();
    fs.utimesSync(own.file, now, now);
  } catch {
    try {
      write(own);
    } catch {
      // The data folder is gone: there is nothing to hold.
    }
  }
}

function changedAt(file: string): number | null {
  try {
    return fs.statSync(file).mtimeMs;
  } catch {
    return null;
  }
}

/** Waits to see whether a program elsewhere renews its file, renewing ours for one that looks at us meanwhile. */
function isRenewed(file: string, own: Own): boolean {
  const before = changedAt(file);
  const pause = new Int32Array(new SharedArrayBuffer(4));
  for (let waited = 0; waited < own.watchMs; waited += own.beatMs) {
    Atomics.wait(pause, 0, 0, own.beatMs);
    renew(own);
    const now = changedAt(file);
    if (now !== before) return now !== null;
  }
  return false;
}

interface Found {
  record: Record;
  elsewhere: boolean;
}

/** What holds through a file: nothing when it is not a record, or of a program that is gone. */
function holding(file: string, own: Record): Found | null {
  const record = read(file);
  if (!record) return null;
  const where = whereOf(record, own);
  if (where === 'gone') return null;
  // Our id in another file is of a process that had it before.
  if (where === 'here' && (record.pid === own.pid || !stillRuns(record))) return null;
  return { record, elsewhere: where === 'elsewhere' };
}

/** Two desktop apps are Electron's to keep apart. */
const mayShare = (mine: DataOwner, other: DataOwner): boolean => mine !== 'server' && other !== 'server';

const asHolder = ({ record: { pid, app, host }, elsewhere }: Found): DataHolder => ({ pid, app, ...(elsewhere && { elsewhere: host }) });

/** The first other program that has the folder and cannot share it; the files of those that are gone are taken away. */
function otherHolder(folder: string, own: Own): DataHolder | null {
  for (const name of fs.readdirSync(folder)) {
    const file = path.join(folder, name);
    if (!name.endsWith('.json') || file === own.file) continue;
    const found = holding(file, own.record);
    if (found && mayShare(own.record.app, found.record.app)) continue;
    if (!found || (found.elsewhere && !isRenewed(file, own))) {
      fs.rmSync(file, { force: true });
      continue;
    }
    return asHolder(found);
  }
  return null;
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
  const { here = instanceHere(), beatMs = BEAT_MS, watchMs = WATCH_MS } = host;
  // A name of its own: two containers may give their programs one process id.
  const record = { pid, app, start: startOf(pid), ...here };
  const own: Own = { record, file: path.join(folder, `${pid}-${randomUUID().slice(0, 8)}.json`), beatMs, watchMs };
  write(own);
  let beat: ReturnType<typeof setInterval> | null = null;
  const release = (): void => {
    if (beat) clearInterval(beat);
    fs.rmSync(own.file, { force: true });
  };
  // Its own file first, then the others': of two that start together, neither goes on unseen.
  let held: DataHolder | null | undefined = otherHolder(folder, own);
  if (!held && app === 'server')
    held = electronLocks(data, host)
      .map(electronHolder)
      .find((holder) => holder !== null);
  if (held) {
    release();
    return { held };
  }
  beat = setInterval(() => renew(own), beatMs);
  beat.unref();
  return { held: null, release };
}

export function heldMessage({ pid, app, lock, elsewhere }: DataHolder, data: string): string {
  const who = app === 'server' ? 'Axiboard Server' : 'The Axiboard app';
  const on = elsewhere === undefined ? '' : ` on ${elsewhere}`;
  const said = `${who} (process ${pid}${on}) is using the data folder ${data}. Close it first, or give this one a folder of its own with AXIBOARD_DATA_DIR.`;
  return lock === undefined ? said : `${said} If it is not running, delete ${lock}.`;
}

/** Which of the two apps this process is, as it said when it asked for the data folder; null before. */
let program: DataOwner | null = null;

/** Is this process Axiboard Server? It takes its data folder before it loads main.ts, so main.ts's parts can ask. */
export const runsInServer = (): boolean => program === 'server';

/** Takes the data folder until this process ends. Gives back who has it, in words, when it is not free. */
export function holdDataFolder(app: DataOwner): string | null {
  program = app;
  const data = dataFolder();
  const claim = claimDataFolder(data, app);
  if (claim.held) return heldMessage(claim.held, data);
  process.on('exit', claim.release);
  return null;
}
