// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The user's own installers as a file: exported to where this device saves or shares files, imported from one picked here.
// The computer writes and reads the file's words (common/installers/list-file.ts).
import { pickJson, shareJson } from '@/files/json-file';
import { act } from '@/projects/queries';
import { queryClient } from '@/remote/query';
import { exportedText, importedText } from '@axiboard/shared/installers-text';

/** The most a list of installers can be, as the computer takes it. */
const MOST_BYTES = 1_000_000;

/** What came of it, in words; '' when nothing was done. */
export async function exportInstallers(): Promise<string> {
  const { text, count } = await act<{ text: string; count: number }>('export-installers-text', []);
  await shareJson('installers.json', text, 'Export installers');
  return exportedText(count);
}

export async function importInstallers(): Promise<string> {
  const text = await pickJson(MOST_BYTES, 'This file is too large for a list of installers.');
  if (text === null) return '';
  const read = await act<{ added: number; duplicates: number; invalid: number }>('import-installers-text', [text]);
  await queryClient.invalidateQueries({ queryKey: ['installers'] });
  return importedText(read);
}
