// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import * as Crypto from 'expo-crypto';
import { Alert } from 'react-native';

import type { SentUploadAnswer } from '@axiboard/shared/remote/dto-files';
import { SENT_PIECE_BYTES, sendProblem, type SendAnswer } from '@axiboard/shared/send-model';

import { barProgress, DownloadCancelled, keptAwake, oneTransfer, showInBar } from '@/files/download';
import { ABORT_TIMEOUT_MS, CHUNK_TIMEOUT_MS, sendPieces, withFile, type UploadItem } from '@/files/upload';
import { request } from '@/store/connection';

import { useCenterDialogs, type Draft } from './dialogs';

// Send: a text and files of this device to the computer and the other devices
// paired with it. The files go up to the computer first, a piece at a time, with
// the bar every transfer has (files/download.ts); then the computer gives what
// was sent to each. Who is away gets it when they connect.

/** One file up to the computer: the id it has there. */
async function bring({ uri, name }: UploadItem): Promise<string> {
  const upload = Crypto.randomUUID();
  const put = (piece: object) => request('upload-sent-file-chunk', [name, { upload, offset: 0, ...piece }], { timeoutMs: CHUNK_TIMEOUT_MS });
  try {
    const answer = await withFile(uri, (reader) => sendPieces<SentUploadAnswer>(reader, (piece) => put({ ...piece, size: reader.size }), { ...barProgress, pieceBytes: SENT_PIECE_BYTES }));
    if (!answer.file) throw new Error('The computer did not take the file');
    return answer.file.id;
  } catch (err) {
    // The computer forgets what came of it.
    request('upload-sent-file-chunk', [name, { upload, offset: 0, abort: true }], { timeoutMs: ABORT_TIMEOUT_MS }).catch(() => {});
    throw err;
  }
}

const bringAll = (files: UploadItem[]): Promise<string[]> => oneTransfer(() => keptAwake(async () => {
  const ids: string[] = [];
  for (const [i, file] of files.entries()) {
    showInBar(file.name, { upload: true, index: i + 1, count: files.length });
    ids.push(await bring(file));
  }
  return ids;
}));

/** Sends it: how many devices got it, or null when Cancel stopped it. Rejects with a message to show. */
export async function sendToDevices({ to, text, files }: Draft): Promise<number | null> {
  try {
    const ids = files.length ? await bringAll(files) : [];
    const answer: SendAnswer = await request('send-notification', [{ to, text, files: ids }]);
    if ('error' in answer) throw new Error(answer.error);
    return answer.sent;
  } catch (err) {
    if (err instanceof DownloadCancelled) return null;
    throw err;
  }
}

/** Why the draft cannot go as it is; '' when it can. */
export const draftProblem = ({ to, text, files }: Draft): string => (
  sendProblem({ to, text, files: files.map(({ name, size = 0 }) => ({ name, size })) }));

/** Sends what is written in the dialog, which is out of the way meanwhile: back as it was when it did not go. */
export async function sendDraft(): Promise<void> {
  const { draft, close, clear, openSend } = useCenterDialogs.getState();
  close();
  try {
    if (await sendToDevices(draft) === null) openSend();
    else clear();
  } catch (err: any) {
    openSend();
    Alert.alert('It was not sent', err?.message || String(err));
  }
}
