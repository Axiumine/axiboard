// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';

import { attachmentName, MAX_ATTACHMENT_BYTES, TOO_LARGE } from '@/sessions/attachments';
import { request } from '@/store/connection';

// A project's picture, chosen on the phone: the file goes to the computer as it
// is (import-project-icon), which resizes and crops it and tells every screen.

const ICON_TYPES = ['image/png', 'image/jpeg', 'image/svg+xml'];
const ICON_NAME = /\.(png|jpe?g|svg)$/i;
const EXTENSION_OF: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/svg+xml': 'svg' };
// An 8 MB upload over a slow network.
const UPLOAD_TIMEOUT_MS = 120_000;

export type PickedFile = { uri: string; name: string; mimeType?: string; size?: number };

export type IconIO = {
  pick: () => Promise<PickedFile | null>;
  readFile: (uri: string) => { size: number; base64(): Promise<string> };
  request: <T = any>(method: string, params?: unknown[], options?: { timeoutMs?: number }) => Promise<T>;
};

const deviceIO: IconIO = {
  pick: async () => {
    // Copied to the cache so expo-file-system can read it right away.
    const result = await DocumentPicker.getDocumentAsync({ type: ICON_TYPES, multiple: false, copyToCacheDirectory: true });
    return result.canceled ? null : (result.assets[0] ?? null);
  },
  readFile: (uri) => new File(uri),
  request,
};

/** The file's name as the computer reads its kind: with the extension of its type when it has none. */
export function iconFileName({ name, mimeType }: Pick<PickedFile, 'name' | 'mimeType'>): string | null {
  if (ICON_NAME.test(name)) return attachmentName(name);
  const extension = mimeType ? EXTENSION_OF[mimeType] : undefined;
  return extension ? attachmentName(`${name || 'icon'}.${extension}`) : null;
}

/** A picture picked and checked, ready to send to the computer. */
export type PickedIcon = { name: string; base64: string };

/** Pick a file in the phone's file browser. Null when cancelled. */
export async function pickIcon(io: IconIO = deviceIO): Promise<PickedIcon | null> {
  const picked = await io.pick();
  if (!picked) return null;
  const name = iconFileName(picked);
  if (!name) throw new Error('Choose a PNG, JPG or SVG image.');
  if ((picked.size ?? 0) > MAX_ATTACHMENT_BYTES) throw new Error(TOO_LARGE);
  const file = io.readFile(picked.uri);
  // The size can be unknown to the picker: the file says.
  if (file.size > MAX_ATTACHMENT_BYTES) throw new Error(TOO_LARGE);
  if (!file.size) throw new Error('The file is empty');
  return { name, base64: await file.base64() };
}

/** Make a picked picture the project's. */
export async function uploadIcon(projectId: string, icon: PickedIcon, io: IconIO = deviceIO): Promise<void> {
  const answer = await io.request('import-project-icon', [projectId, icon.name, icon.base64], { timeoutMs: UPLOAD_TIMEOUT_MS });
  if (!answer?.ok) throw new Error(answer?.error || 'The computer did not save the icon');
}

/** Pick a file in the phone's file browser and make it the project's picture. False when cancelled. */
export async function chooseProjectIcon(projectId: string, io: IconIO = deviceIO): Promise<boolean> {
  const icon = await pickIcon(io);
  if (!icon) return false;
  await uploadIcon(projectId, icon, io);
  return true;
}
