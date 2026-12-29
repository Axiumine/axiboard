// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Adding, editing, exporting and importing installers, which only the computer may do (src/main/installers/ipc.ts). The
// desktop app asks for the file in a dialog: here its path is written and goes with the call.
import { exportedText, importedText } from '@axiboard/shared/installers-text';
import { homedir } from 'node:os';
import path from 'node:path';
import { fieldsOf } from '../../../../src/common/unknown-values';
import type { Link } from '../../link/link';
import type { FormValues } from '../../ui/form-model';

/** What the computer is given of an entry (src/common/installers/model.ts, which checks it). */
export type InstallerInput = Readonly<Record<'url' | 'description' | 'category', string>>;

export const inputOf = (values: FormValues): InstallerInput => ({ url: String(values['url']), description: String(values['description']), category: String(values['category']) });

/** The fields of an answer; what the computer refused is thrown. */
function answerOf(answer: unknown): Record<string, unknown> {
  const fields = fieldsOf(answer);
  if (typeof fields['error'] === 'string') throw new Error(fields['error']);
  return fields;
}

/** Saves a new entry (`id` null) or a change of one. */
export async function saveInstaller(link: Link, id: string | null, fields: InstallerInput): Promise<void> {
  answerOf(await link.computer('save-installer', id, fields));
}

/** The path written by the user, with `~/` as a shell reads it. */
export function filePathOf(written: string): string {
  const typed = written.trim();
  return typed.startsWith('~/') ? path.join(homedir(), typed.slice(2)) : typed;
}

/** Writes the user's own entries to a file; answers what to say of it, '' when nothing was written. */
export async function exportInstallers(link: Link, filePath: string): Promise<string> {
  const { count } = answerOf(await link.computer('export-installers', filePath));
  return typeof count === 'number' ? exportedText(count) : '';
}

/** Adds the entries of a file that the list does not have; answers what to say of it, '' when nothing was read. */
export async function importInstallers(link: Link, filePath: string): Promise<string> {
  const { added, duplicates, invalid } = answerOf(await link.computer('import-installers', filePath));
  return typeof added === 'number' ? importedText({ added, duplicates: Number(duplicates), invalid: Number(invalid) }) : '';
}
