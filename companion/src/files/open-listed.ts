// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { Href } from 'expo-router';

import { request } from '@/store/connection';

/**
 * Where a file of the computer's Files tab opens: as a project file when it is
 * in a folder the phone can browse (so its links and its folder work as
 * usual), otherwise on its own, as a listed file.
 */
export async function listedFileHref(filePath: string): Promise<Href> {
  try {
    const place = await request('locate-file', [filePath]);
    if (place && place.type === 'file' && place.root && place.relativePath) {
      return { pathname: '/file', params: { root: place.root, path: place.relativePath } };
    }
  } catch {
    // An older computer, or none: the file opens on its own.
  }
  return { pathname: '/file', params: { listed: filePath } };
}
