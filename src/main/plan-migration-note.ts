// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The text that goes into a project's note when its plan moves (plan-migration.ts): what a file had that is not a phase,
// an item or a todo, the text 1.6 kept, and a plan.md a session wrote later.

import fs from 'fs';
import path from 'path';
import { fieldsOf } from '../common/unknown-values';
import { toLf } from './plan-store';
import { NOTE_FILE, type MigrationContext, type PlanProject } from './plan-migration-context';
import { backUp, backupRoot, flushDir, isDirectory, readFile, sha256, writeDurable } from './plan-migration-files';

/** A section for the note: a heading, and the text under it. */
export type NoteSection = { heading: string; text: string };

/** `note` with the section at its end, unless its text is there already. */
function withSection(note: string, { heading, text }: NoteSection): string {
  const body = toLf(text).trim();
  if (!body || toLf(note).includes(body)) return note;
  const base = note.trimEnd();
  const kept = base ? `${base}\n\n` : '';
  return `${kept}## ${heading}\n\n${body}\n`;
}

/**
 * Adds sections at the end of the project's note, each once: one whose text
 * the note has already is left out, so a try made again adds nothing twice.
 * Written whole through a file beside it, flushed, then renamed over it.
 */
export function addToNote(project: PlanProject, sections: NoteSection[]): void {
  const file = path.join(project.root, NOTE_FILE);
  const current = readFile(file);
  const before = current ? current.toString('utf8') : '';
  const note = sections.reduce(withSection, before);
  if (note === before) return;
  const tmp = path.join(project.root, `.${NOTE_FILE}.axiboard-${process.pid}.tmp`);
  try {
    writeDurable(tmp, note);
    fs.renameSync(tmp, file);
  } catch (err) {
    try {
      fs.unlinkSync(tmp);
    } catch {
      /* it was never written */
    }
    throw err;
  }
  flushDir(project.root);
}

/** A name for the copy of the text: one that is free, or holds the same text already. */
function textBackupName(dir: string, date: string, data: Buffer): string {
  let name = `plan-text-${date}.md`;
  let n = 2;
  for (;;) {
    const existing = readFile(path.join(dir, name));
    if (!existing || sha256(existing) === sha256(data)) return name;
    name = `plan-text-${date}-${n}.md`;
    n += 1;
  }
}

/**
 * The free text 1.6 kept (plan_docs), when a project still has one: copied
 * into .axiboard-backup/plan-text-<date>.md (flushed and read back), added to
 * the note, then emptied in the database, where its versions stay
 * (plan_doc_revisions) and its whole text (plan_imports, kind 'text').
 * Nothing changes when a step fails: the next start tries again.
 */
export function retireText({ db, store, now, log }: MigrationContext, project: PlanProject): boolean {
  const row = db.getProject(project.id);
  if (!row || row.planStore !== 'db' || !isDirectory(row.root)) return false;
  const { body } = store.readText(row.id);
  if (!body.trim()) return false;
  const stamp = now();
  const date = stamp.slice(0, 10);
  const data = Buffer.from(body, 'utf8');
  const dir = backupRoot(row);
  let name: string;
  try {
    fs.mkdirSync(dir, { recursive: true });
    name = textBackupName(dir, date, data);
    backUp(dir, name, data);
    flushDir(dir);
    addToNote(row, [{ heading: `The plan's text, moved here from Axiboard's Plan tab (${date})`, text: body }]);
    db.planTransaction(() => {
      db.insertPlanImport({
        projectId: row.id,
        file: 'plan.md',
        kind: 'text',
        importedAt: stamp,
        sha256: sha256(data),
        content: body,
        backupPath: path.join(dir, name),
        revision: store.readText(row.id).revision,
      });
      store.clearText(row.id, null);
    });
  } catch (err) {
    log.error?.(`[plans] could not move the plan's text of ${row.name} into its note`, fieldsOf(err).message || String(err));
    return false;
  }
  log.info?.(`[plans] moved the plan's text of ${row.name} into its note; a copy is ${path.join(dir, name)}`);
  return true;
}

/** A plan.md 1.6 kept waiting for Use it or Discard: into the note too, as the Plan tab no longer offers them. */
export function notePending({ db, log }: MigrationContext, project: PlanProject): void {
  for (const row of db.listPlanImports(project.id)) {
    if (row.kind !== 'pending') continue;
    try {
      addToNote(project, [{ heading: `plan.md written by a session after the plan moved into Axiboard (${row.importedAt.slice(0, 16).replace('T', ' ')} UTC)`, text: toLf(row.content) }]);
      db.updatePlanImport(row.id, { kind: 'noted' });
    } catch (err) {
      log.error?.(`[plans] could not move a plan.md of ${project.name} into its note`, fieldsOf(err).message || String(err));
    }
  }
}
