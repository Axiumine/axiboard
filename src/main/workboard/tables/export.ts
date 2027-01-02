// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The tables of a project as files, before the project is deleted: each as CSV, and as a file that can be brought in again.
import fs from 'fs';
import path from 'path';
import { tableToCsv, writeTableFile } from '../../../../shared/src/workboard/data/transfer';
import { messageOf } from '../../../common/unknown-values';
import { fileNameOf } from '../files';
import type { ExportedProject } from '../export';
import type { TableStore } from './store';

function tableFiles(store: TableStore, projectId: string): Map<string, string> {
  const files = new Map<string, string>();
  for (const { id, name } of store.list(projectId)) {
    const base = fileNameOf(name, 'table');
    const free = files.has(`${base}.csv`) ? `${base} ${id.slice(0, 8)}` : base;
    const def = store.def(projectId, id);
    const records = store.records(id);
    files.set(`${free}.csv`, tableToCsv(def, records));
    files.set(`${free}.table.json`, writeTableFile(def, records));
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

/** Where its tables were written, as the boards are (../export.ts); or why they could not be kept. */
export function exportTablesBeforeDelete(store: TableStore, project: ExportedProject, { dataDir, now }: { dataDir: string; now: Date }): { dir: string | null } | { error: string } {
  const files = tableFiles(store, project.id);
  if (files.size === 0) return { dir: null };
  const stamp = now.toISOString().slice(0, 19).replace(/[:T]/g, '-');
  const inFolder = path.join(project.root, '.axiboard-backup', `removed-project-${stamp}`, 'tables');
  const folderError = fs.existsSync(project.root) ? writeAll(inFolder, files) : 'its folder is not there';
  if (folderError === null) return { dir: inFolder };
  const inData = path.join(dataDir, 'workboard-exports', `${fileNameOf(project.name, project.id)}-${stamp}-tables`);
  const dataError = writeAll(inData, files);
  return dataError === null ? { dir: inData } : { error: `The project was not removed: its tables could not be kept as files (${folderError}; ${dataError}).` };
}
