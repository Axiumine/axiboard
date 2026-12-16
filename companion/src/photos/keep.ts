// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { File, Paths } from 'expo-file-system';

let made = 0;

/** A JPEG of the app's making, where it can be shown and read from like one the user picked. */
export async function keepJpeg(base64: string): Promise<{ uri: string; size: number | undefined }> {
  const file = new File(Paths.cache, `edited-${Date.now()}-${++made}.jpg`);
  file.create();
  await file.write(base64, { encoding: 'base64' });
  return { uri: file.uri, size: file.size || undefined };
}
