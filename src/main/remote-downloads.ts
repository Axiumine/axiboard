// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The downloads for a paired device: a job's log, a run's log archive, an artifact (GitHub), a job's log and artifacts
// (GitLab), a project's activity history and an archive of the Git Graph (remote-git-graph.ts). The computer writes the file into a folder of its own inside its data folder,
// the device reads it piece by piece as it reads a project's file, then says it is done. A device names no path: it gets an
// id that only it can read. One file per device; it is removed when the device says so, asks for another, stays silent too
// long (less once it has disconnected), and what is left of an earlier run goes when the app starts.
import { randomUUID } from 'crypto';
import fs from 'fs';
import path from 'path';
import { fieldsOf } from '../common/unknown-values';
import * as actionsEdits from './actions-edits';
import { historyWriter } from './download-history-writer';
import { saveArtifacts, saveLog } from './gitlab/pipeline-downloads';
import { fileNameOf } from './ipc/gitlab-pipelines';
import { allow } from './remote-api';
import { arrayOf, fields, isInt, isPath, isString, oneOf, optional, type Check } from './remote-checks';
import { readProjectFileChunk } from './remote-files';
import type { ClientHandle } from './remote-server';
import type { PreparedDownload } from '../../shared/src/remote/dto-downloads';

/** Silent this long, a download is over: the device may be choosing where to put it. */
const IDLE_MS = 15 * 60_000;
/** Once disconnected: long enough to come back to a download it was in the middle of. */
const GONE_MS = 2 * 60_000;

interface Held {
  id: string;
  dir: string;
  name: string;
  timer?: NodeJS.Timeout;
}

/** By the device's id, which a reconnection keeps. */
const held = new Map<string, Held>();

const root = (): string => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- read when called: loading db opens the database
  const { DATA_DIR } = require('./db') as { DATA_DIR: string };
  return path.join(DATA_DIR, 'phone-downloads');
};

const remove = (dir: string): void => {
  fs.rm(dir, { recursive: true, force: true }, () => {});
};

function drop(device: string): void {
  const file = held.get(device);
  if (!file) return;
  clearTimeout(file.timer);
  held.delete(device);
  remove(file.dir);
}

function expireIn(device: string, ms: number): void {
  const file = held.get(device);
  if (!file) return;
  clearTimeout(file.timer);
  file.timer = setTimeout(() => drop(device), ms);
  file.timer.unref();
}

/** What a save that wrote nothing says. */
function notWritten({ error, code }: Record<string, unknown>): PreparedDownload {
  return { ok: false, error: typeof error === 'string' ? error : 'The file could not be written.', ...(typeof code === 'string' ? { code } : {}) };
}

/** A new folder, the file `write` saves into it (the desktop's own functions say { ok, path }, the history { saved }), and the id the device reads it by. */
async function prepare(client: ClientHandle, write: (fileIn: (name: string) => string) => unknown): Promise<PreparedDownload> {
  const device = client.device.id;
  drop(device);
  const dir = path.join(root(), randomUUID());
  let kept = false;
  try {
    await fs.promises.mkdir(dir, { recursive: true, mode: 0o700 });
    const answer = fieldsOf(await write((name) => path.join(dir, name)));
    const file = answer['saved'] ?? answer['path'];
    if (typeof file !== 'string') return notWritten(answer);
    const { size } = await fs.promises.stat(file);
    drop(device);
    const id = randomUUID();
    held.set(device, { id, dir, name: path.basename(file) });
    expireIn(device, IDLE_MS);
    kept = true;
    return { ok: true, download: id, name: path.basename(file), size };
  } finally {
    if (!kept) remove(dir);
  }
}

function chunk(client: ClientHandle, id: string, offset: number) {
  const file = held.get(client.device.id);
  if (file?.id !== id) return { ok: false, error: 'The computer no longer has this download. Start it again.' };
  expireIn(client.device.id, IDLE_MS);
  return readProjectFileChunk(file.dir, file.name, offset);
}

function discard(client: ClientHandle, id: string): { ok: true } {
  if (held.get(client.device.id)?.id === id) drop(client.device.id);
  return { ok: true };
}

/** A device that disconnected has a short while to come back for its file. */
function deviceDownloadsGone(client: ClientHandle): void {
  expireIn(client.device.id, GONE_MS);
}

/** What an earlier run of the app left. */
function purgeDownloads(): void {
  remove(root());
}

// The Git folder of a project, checked as the Actions and Pipelines views check it.
function gitFolder(projectId: string, folderPath: string): string {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- read when called, as main loads it
  const projects = require('./projects') as typeof import('./projects');
  return projects.requireGitFolder(projectId, folderPath).path;
}

const isId = isString(200);
const isRemote: Check = (v) => typeof v === 'string' && isString(200)(v) && !v.startsWith('-');
const isBigId: Check = (v) => typeof v === 'number' && Number.isSafeInteger(v) && v > 0;
const isName = optional(isString(255));

interface Options {
  remote?: string | null;
  name?: string;
  jobId?: number;
  runId?: number;
  attempt?: number | null;
  artifactId?: number;
  what?: 'log' | 'artifacts';
}

// The checks before each method give its parameters their shape.
allow('prepare-actions-artifact', [isId, isPath, fields({ remote: optional(isRemote), artifactId: isBigId, name: isName }, ['artifactId'])], {
  run: (client: ClientHandle, projectId: string, folderPath: string, opts: Options) => {
    const dir = gitFolder(projectId, folderPath);
    return prepare(client, (fileIn) => actionsEdits.saveArtifactZip(dir, { remote: opts.remote ?? null, artifactId: opts.artifactId, filePath: fileIn(`${fileNameOf(opts.name, 'artifact')}.zip`) }));
  },
});

allow('prepare-actions-log', [isId, isPath, fields({ remote: optional(isRemote), jobId: optional(isBigId), runId: optional(isBigId), attempt: optional(isInt(1, 100)), name: isName })], {
  run: (client: ClientHandle, projectId: string, folderPath: string, opts: Options) => {
    const dir = gitFolder(projectId, folderPath);
    const job = opts.jobId != null;
    return prepare(client, (fileIn) =>
      actionsEdits.saveLog(dir, {
        remote: opts.remote ?? null,
        jobId: job ? opts.jobId : null,
        runId: job ? null : opts.runId,
        attempt: opts.attempt ?? null,
        filePath: fileIn(`${fileNameOf(opts.name, job ? 'job-log' : 'logs')}.${job ? 'txt' : 'zip'}`),
      }),
    );
  },
});

allow('prepare-gitlab-download', [isId, isPath, fields({ remote: optional(isRemote), jobId: isBigId, what: oneOf('log', 'artifacts'), name: isName }, ['jobId', 'what'])], {
  run: (client: ClientHandle, projectId: string, folderPath: string, opts: Options) => {
    const dir = gitFolder(projectId, folderPath);
    const log = opts.what === 'log';
    return prepare(client, (fileIn) =>
      (log ? saveLog : saveArtifacts)(dir, {
        remote: opts.remote ?? null,
        jobId: opts.jobId,
        filePath: fileIn(`${fileNameOf(opts.name, log ? 'job-log' : 'artifacts')}.${log ? 'log' : 'zip'}`),
      }),
    );
  },
});

allow('prepare-history-download', [isId, fields({ sections: arrayOf(isString(40), 20), since: optional(isString(40)), until: optional(isString(40)) }, ['sections'])], {
  run: (client: ClientHandle, projectId: string, request: unknown) => {
    const write = historyWriter();
    if (!write) return { ok: false, error: 'The history cannot be written now.' };
    return prepare(client, (fileIn) => write(projectId, request, fileIn));
  },
});

allow('read-download-chunk', [isId, isInt(0, Number.MAX_SAFE_INTEGER)], { run: chunk });
allow('discard-download', [isId], { run: discard });

export { deviceDownloadsGone, prepare, purgeDownloads };
