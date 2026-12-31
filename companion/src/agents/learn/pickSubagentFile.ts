// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A subagent file that is on this device, to be sent as text (read-agent-import-text).

import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';

import { whilePicking } from '@/terminal/app-active';
import { SUBAGENT_MOST_BYTES } from '@axiboard/shared/agents-learn-package';

/** Null when the user closes the picker. */
export async function pickSubagentFile(): Promise<{ name: string; text: string } | null> {
  // Copied to the cache so expo-file-system can read it right away.
  const result = await whilePicking(() => DocumentPicker.getDocumentAsync({ type: '*/*', multiple: false, copyToCacheDirectory: true }));
  const asset = result.canceled ? undefined : result.assets[0];
  if (!asset) return null;
  const tooLarge = `${asset.name} is too large to be a subagent.`;
  if ((asset.size ?? 0) > SUBAGENT_MOST_BYTES) throw new Error(tooLarge);
  const text = await new File(asset.uri).text();
  if (text.length > SUBAGENT_MOST_BYTES) throw new Error(tooLarge);
  return { name: asset.name, text };
}
