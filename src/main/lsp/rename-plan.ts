// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a language server's rename does to the files, for a paired device (device-code.ts): the edits by file, and the files
// that take another name. A device that says it can show them is told of the files outside the projects' folders too, by
// their paths, and nothing is written before its user has agreed to that list: the token names it whole.

import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { isUtf8 } from 'buffer';
import type { CodeRenameAnswer } from '../../../shared/src/remote/dto-code';
import { isList, isRecord } from '../../common/unknown-values';
import { ownWrite } from '../agent-setup/own-writes';
import { MAX_PREVIEW_BYTES } from '../project-files';
import { writeFileEdits, type FileEdits, type TextEdit } from './apply-edits';
import { deviceFile, pathOfUri } from './device-places';

interface FileMove {
  from: string;
  to: string;
}
export interface RenamePlan {
  edits: FileEdits;
  moves: FileMove[];
}

const OUTSIDE = 'This rename also changes files outside the project: do it on the computer.';
const MOVES = 'This rename also moves files: do it on the computer.';

/** The edits of a file, as the server sends them. */
const areEdits = (value: unknown): value is TextEdit[] => isList(value) && value.length > 0;

/** A WorkspaceEdit as a plan; null when it also makes or deletes files, or does what is not known here. */
export function planOf(answer: unknown): RenamePlan | null {
  const edit = isRecord(answer) ? answer : {};
  const plan: RenamePlan = { edits: {}, moves: [] };
  const add = (uri: unknown, edits: unknown) => {
    const file = pathOfUri(uri);
    if (areEdits(edits)) plan.edits[file] = [...(plan.edits[file] ?? []), ...edits];
  };
  if (isRecord(edit['changes'])) for (const [uri, edits] of Object.entries(edit['changes'])) add(uri, edits);
  for (const change of isList(edit['documentChanges']) ? edit['documentChanges'] : []) {
    if (!isRecord(change)) return null;
    if (change['kind'] === 'rename') plan.moves.push({ from: pathOfUri(change['oldUri']), to: pathOfUri(change['newUri']) });
    else if (isRecord(change['textDocument'])) add(change['textDocument']['uri'], change['edits']);
    else return null;
  }
  return plan;
}

/** What names one rename: the files and every change, so that only the list the user saw is applied. */
const tokenOf = (plan: RenamePlan): string => crypto.createHash('sha256').update(JSON.stringify(plan)).digest('hex');

/** A path as a person reads it. */
function shown(file: string): string {
  const inHome = path.relative(os.homedir(), file);
  return inHome.startsWith('..') || path.isAbsolute(inHome) ? file : `~${path.sep}${inHome}`;
}

/** Why the plan is not one to agree to, or null. A file with no path is one a server keeps to itself. */
function whyNot({ edits, moves }: RenamePlan, { isInside, showsAll }: { isInside: boolean; showsAll: boolean }): string | null {
  if ('' in edits || (!showsAll && !isInside)) return OUTSIDE;
  if (!showsAll && moves.length) return MOVES;
  return Object.keys(edits).length || moves.length ? null : 'Nothing to rename here';
}

/** The files the plan changes, for the user to agree to. `showsAll`: the device shows those outside the projects, and the moves. */
export function listOf(roots: string[], plan: RenamePlan, showsAll: boolean): CodeRenameAnswer {
  const files: NonNullable<CodeRenameAnswer['files']> = [];
  const outside: NonNullable<CodeRenameAnswer['outside']> = [];
  for (const [file, changes] of Object.entries(plan.edits)) {
    const at = deviceFile(roots, file);
    if (at) files.push({ ...at, edits: changes.length });
    else outside.push({ path: shown(file), edits: changes.length });
  }
  const error = whyNot(plan, { isInside: !outside.length, showsAll });
  if (error !== null) return { ok: false, error };
  const moves = plan.moves.map(({ from, to }) => ({ from: shown(from), to: shown(to) }));
  return { ok: true, token: tokenOf(plan), files, ...(outside.length && { outside }), ...(moves.length && { moves }) };
}

/** A file this can rewrite whole without damage, as a device's save writes it. */
function isEditable(file: string): boolean {
  const bytes = fs.readFileSync(file);
  return bytes.length <= MAX_PREVIEW_BYTES && isUtf8(bytes);
}

/** Whether the file can take its new name: it is there, and nothing else has that name. */
const canMove = ({ from, to }: FileMove): boolean => !!from && !!to && fs.existsSync(from) && !fs.existsSync(to);

/** The plan carried out as the user saw it: the edits, then the new names. Nothing is done when a part of it cannot be. */
export function carryOut(plan: RenamePlan, list: CodeRenameAnswer, onMoved: (move: FileMove) => void): CodeRenameAnswer {
  if (!Object.keys(plan.edits).every(isEditable)) return { ok: false, error: 'A file is too large or is not UTF-8 text: rename on the computer.' };
  if (!plan.moves.every(canMove)) return { ok: false, error: 'A file cannot take its new name: rename on the computer.' };
  // Every file is one of the list the user agreed to, in a project or not.
  const written = writeFileEdits(plan.edits, { folderOf: () => true });
  if ('error' in written) return { ok: false, error: 'Could not write the files: check them on the computer.' };
  for (const move of plan.moves) {
    try {
      ownWrite([move.from, move.to], () => {
        fs.mkdirSync(path.dirname(move.to), { recursive: true });
        fs.renameSync(move.from, move.to);
      });
    } catch {
      return { ok: false, error: 'The names were changed in the files, and a file could not take its new one: check it on the computer.' };
    }
    onMoved(move);
  }
  return { ...list, applied: true };
}
