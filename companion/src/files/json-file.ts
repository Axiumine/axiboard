// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A list of the computer as a JSON file of this device: saved or shared from here, and read from one picked here.
import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

import { whilePicking } from '@/terminal/app-active';

export async function shareJson(name: string, text: string, title: string): Promise<void> {
  const file = new File(Paths.cache, name);
  await file.write(text);
  await whilePicking(() => Sharing.shareAsync(file.uri, { mimeType: 'application/json', dialogTitle: title }));
}

/** The text of the file picked; null when the user closes the picker. */
export async function pickJson(mostBytes: number, tooLarge: string): Promise<string | null> {
  const result = await whilePicking(() => DocumentPicker.getDocumentAsync({ type: '*/*', multiple: false, copyToCacheDirectory: true }));
  const asset = result.canceled ? undefined : result.assets[0];
  if (!asset) return null;
  if ((asset.size ?? 0) > mostBytes) throw new Error(tooLarge);
  return new File(asset.uri).text();
}
