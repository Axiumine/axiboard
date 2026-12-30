// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import * as threads from 'worker_threads';
import { readdirSync } from 'fs';
import { join } from 'path';
import { getFolderIndexMtimeMs } from '../main/folder-index-state';
import { fieldOf, fieldsOf, messageOf } from '../common/unknown-values';
// @types/node declares workerData as any: it is taken here as a value nothing has declared.
const workerData = fieldOf(threads, 'workerData');
const { parentPort } = threads;
// What this worker uses of the default harness (Claude's reads the folder key too).
interface ScanHarness {
  deriveProjectPath: (folderPath: string, folder: string) => string | null;
  readSessionFile: (file: string, folder: string, projectPath: string) => unknown;
}
// eslint-disable-next-line @typescript-eslint/no-require-imports -- it exports through module.exports, which has no type for an import
const { getHarness, DEFAULT_HARNESS } = require('../main/harnesses') as { getHarness: (harnessId?: string) => ScanHarness; DEFAULT_HARNESS: string };

interface FolderResult {
  folder: string;
  projectPath: string;
  sessions: unknown[];
  indexMtimeMs: number;
}

if (!parentPort) throw new Error('scan-projects must run in a worker thread');
const port = parentPort;

const { deriveProjectPath, readSessionFile } = getHarness(DEFAULT_HARNESS);

const PROJECTS_DIR = String(fieldsOf(workerData).projectsDir);

function readFolderFromFilesystem(folder: string): FolderResult | null {
  const folderPath = join(PROJECTS_DIR, folder);
  const projectPath = deriveProjectPath(folderPath, folder);
  if (!projectPath) return null;
  const sessions: unknown[] = [];
  const indexMtimeMs = getFolderIndexMtimeMs(folderPath);

  try {
    const jsonlFiles = readdirSync(folderPath).filter((f) => f.endsWith('.jsonl'));
    for (const file of jsonlFiles) {
      const s = readSessionFile(join(folderPath, file), folder, projectPath);
      if (s) sessions.push(s);
    }
  } catch {
    // A folder that cannot be listed gives the sessions read so far.
  }

  return { folder, projectPath, sessions, indexMtimeMs };
}

// Scan all folders
try {
  const folders = readdirSync(PROJECTS_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory() && d.name !== '.git')
    .map((d) => d.name);

  const results: FolderResult[] = [];
  for (const [i, folder] of folders.entries()) {
    if (i % 5 === 0 || i === folders.length - 1) {
      port.postMessage({ type: 'progress', text: `Scanning projects (${i + 1}/${folders.length})…` });
    }
    const result = readFolderFromFilesystem(folder);
    if (result) results.push(result);
  }
  port.postMessage({ ok: true, results });
} catch (err) {
  port.postMessage({ ok: false, error: messageOf(err) });
}
