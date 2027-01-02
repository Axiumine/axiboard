// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The boards of a project as files, before the project is deleted: its rows go, and its folder stays. They are written
// where its plan is (.axiboard-backup of its folder) or, when the folder is not there or takes nothing, in the data folder.
// When neither takes them the project is not deleted.
import fs from 'fs';
import path from 'path';
import { messageOf } from '../../common/unknown-values';
import { fileNameOf } from './files';
import type { WorkboardStore } from './store';

const BACKUP_DIR = '.axiboard-backup';
export const BOARD_EXT = '.workboard.json';
/** The version of a board as a file. */
export const BOARD_FORMAT = 1;

export interface ExportedProject {
  id: string;
  name: string;
  root: string;
}

const stampOf = (now: Date): string => now.toISOString().slice(0, 19).replace(/[:T]/g, '-');

/** A board as a file: what anyone with Axiboard can open again. */
export function boardFile(store: Pick<WorkboardStore, 'read'>, projectId: string, boardId: string): string {
  const { board, elements } = store.read(projectId, boardId);
  return `${JSON.stringify({ format: 'axiboard-workboard', version: BOARD_FORMAT, name: board.name, paper: board.paper, elements }, null, 1)}\n`;
}

/** The boards with something on them, by the names of their files. */
function boardsToKeep(store: WorkboardStore, projectId: string): Map<string, string> {
  const files = new Map<string, string>();
  for (const { id, name, count } of store.existing(projectId)) {
    if (count === 0) continue;
    const base = fileNameOf(name, 'board');
    const free = files.has(`${base}${BOARD_EXT}`) ? `${base} ${id.slice(0, 8)}` : base;
    files.set(`${free}${BOARD_EXT}`, boardFile(store, projectId, id));
  }
  return files;
}

function writeAll(dir: string, files: ReadonlyMap<string, string>): string | null {
  try {
    fs.mkdirSync(dir, { recursive: true });
    for (const [name, text] of files) fs.writeFileSync(path.join(dir, name), text, 'utf8');
    return null;
  } catch (err) {
    return messageOf(err);
  }
}

/** The folder its boards were written in, or null when it has none; or why they could not be kept. */
export function exportBeforeDelete(store: WorkboardStore, project: ExportedProject, { dataDir, now }: { dataDir: string; now: Date }): { dir: string | null } | { error: string } {
  const files = boardsToKeep(store, project.id);
  if (files.size === 0) return { dir: null };
  const name = `removed-project-${stampOf(now)}`;
  const inFolder = path.join(project.root, BACKUP_DIR, name, 'workboard');
  // A folder that is gone is not made again: what would be in it is a backup alone.
  const folderError = fs.existsSync(project.root) ? writeAll(inFolder, files) : 'its folder is not there';
  if (folderError === null) return { dir: inFolder };
  const inData = path.join(dataDir, 'workboard-exports', `${fileNameOf(project.name, project.id)}-${stampOf(now)}`);
  const dataError = writeAll(inData, files);
  return dataError === null ? { dir: inData } : { error: `The project was not removed: its boards could not be kept as files (${folderError}; ${dataError}).` };
}
