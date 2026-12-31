// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The user's own installers as a file: exported to where this device saves or shares files, imported from one picked here.
// The computer writes and reads the file's words (common/installers/list-file.ts).
import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

import { act } from '@/projects/queries';
import { queryClient } from '@/remote/query';
import { whilePicking } from '@/terminal/app-active';
import { exportedText, importedText } from '@axiboard/shared/installers-text';

/** The most a list of installers can be, as the computer takes it. */
const MOST_BYTES = 1_000_000;

/** What came of it, in words; '' when nothing was done. */
export async function exportInstallers(): Promise<string> {
  const { text, count } = await act<{ text: string; count: number }>('export-installers-text', []);
  const file = new File(Paths.cache, 'installers.json');
  await file.write(text);
  await whilePicking(() => Sharing.shareAsync(file.uri, { mimeType: 'application/json', dialogTitle: 'Export installers' }));
  return exportedText(count);
}

export async function importInstallers(): Promise<string> {
  const result = await whilePicking(() => DocumentPicker.getDocumentAsync({ type: '*/*', multiple: false, copyToCacheDirectory: true }));
  const asset = result.canceled ? undefined : result.assets[0];
  if (!asset) return '';
  if ((asset.size ?? 0) > MOST_BYTES) throw new Error('This file is too large for a list of installers.');
  const read = await act<{ added: number; duplicates: number; invalid: number }>('import-installers-text', [await new File(asset.uri).text()]);
  await queryClient.invalidateQueries({ queryKey: ['installers'] });
  return importedText(read);
}
