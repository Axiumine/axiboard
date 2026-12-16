// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { keepPicked } from '@/shell/shims/file-system';

/** On a computer in memory, as what is dropped or pasted: the page shows no picture from the app's files. */
export async function keepJpeg(base64: string): Promise<{ uri: string; size: number | undefined }> {
  const bytes = Uint8Array.from(atob(base64), (letter) => letter.charCodeAt(0));
  return { uri: keepPicked(new File([bytes], 'edited.jpg', { type: 'image/jpeg' })), size: bytes.length };
}
