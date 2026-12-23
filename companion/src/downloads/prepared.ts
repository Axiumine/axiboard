// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A file the computer writes for this device (a CI log or artifact, the activity history): asked for, read piece by piece
// as a project's file is, then discarded on the computer (remote-downloads.ts).
import { Alert } from 'react-native';

import { BUSY, downloadFrom, transferRunning } from '@/files/download';
import { request } from '@/store/connection';
import type { PreparedDownload } from '@axiboard/shared/remote/dto-downloads';

/** The computer fetches the file from the service before it answers. */
export const PREPARE_TIMEOUT_MS = 11 * 60_000;
const CHUNK_TIMEOUT_MS = 60_000;

/** Ask for the file and save or share it; what goes wrong is told in an alert. */
export async function downloadPrepared(prepare: () => Promise<PreparedDownload>): Promise<void> {
  try {
    if (transferRunning()) throw new Error(BUSY);
    const made = await prepare();
    if (!made.ok) throw new Error(made.error);
    try {
      const outcome = await downloadFrom((offset) => request('read-download-chunk', [made.download, offset], { timeoutMs: CHUNK_TIMEOUT_MS }), made.name);
      if (outcome === 'saved') Alert.alert('Saved', made.name);
    } finally {
      request('discard-download', [made.download]).catch(() => {});
    }
  } catch (err) {
    Alert.alert('Not downloaded', err instanceof Error ? err.message : String(err));
  }
}
