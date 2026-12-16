// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import * as Original from 'expo-document-picker';

import { keepPicked } from './file-system';

// expo-document-picker on a computer: its own web picker, with the files known
// to the file system's stand-in (file-system.ts), which reads them in pieces.

export async function getDocumentAsync(options: Original.DocumentPickerOptions = {}): Promise<Original.DocumentPickerResult> {
  const result = await Original.getDocumentAsync({ ...options, base64: false } as Original.DocumentPickerOptions);
  if (result.canceled) return result;
  return {
    ...result,
    assets: result.assets.map((asset) => {
      if (!asset.file) return asset;
      URL.revokeObjectURL(asset.uri);
      return { ...asset, uri: keepPicked(asset.file), size: asset.file.size };
    }),
  };
}
