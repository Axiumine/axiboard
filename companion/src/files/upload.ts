// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import * as Crypto from 'expo-crypto';
import * as DocumentPicker from 'expo-document-picker';
import { File, FileMode } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import { Platform } from 'react-native';

import { ConnectionError } from '@/remote/client';
import { attachmentName } from '@/sessions/attachments';
import { toBase64 } from '@axiboard/shared/remote-protocol';
import { request } from '@/store/connection';
import { DEVICE } from '@/shell/words';

import { barProgress, DownloadCancelled, keptAwake, oneTransfer, showInBar, type TransferOutcome } from './download';
import type { UploadAnswer as Answer } from '@axiboard/shared/remote/dto-files';

// Files of the phone into a folder of the computer, several at once: picked
// in the system's file picker or photo library, then sent a piece (2 MB) at
// a time with upload-project-file-chunk, which puts each file in the folder
// once it has all of it. As a download does, it shows in the bar on every
// screen, keeps the screen on, and when the connection drops it waits for the
// computer and sends the piece again (the computer writes it at its offset
// once more). One download or upload at a time (download.ts).

type Request = <T = any>(method: string, params?: unknown[], options?: { timeoutMs?: number }) => Promise<T>;

/** One piece's bytes; in base64 it stays well under the computer's 8 MB a message. */
export const UPLOAD_CHUNK_BYTES = 2 * 1024 * 1024;
// One piece over a slow network.
export const CHUNK_TIMEOUT_MS = 60_000;
export const ABORT_TIMEOUT_MS = 5_000;

/** A file picked on the phone, to upload; its size when the picker knows it. */
export type UploadItem = { uri: string; name: string; size?: number };

/** What becomes of an entry of the same name already in the folder: replaced (the old one to the Trash), or kept beside the new one. */
export type UploadConflict = 'replace' | 'keep-both';

export type UploadSource = 'files' | 'photos';

/** What sendFile needs of a file: its size, and its bytes a piece at a time from the start. */
export type PieceReader = { size: number; read(length: number): Promise<Uint8Array> };

/** Where an uploaded file lands, as the computer named it there. */
export type Uploaded = { relativePath: string; name: string };

/** One piece of a file on its way: where it goes in the file, its bytes, and whether they are the last. */
export type Outgoing = { offset: number; base64: string; last: boolean };

/** How a transfer is followed: what it moved so far, whether to stop, and what to do while the computer is out of reach. `pieceBytes` is how much goes at a time. */
export type Following = {
  pieceBytes?: number;
  onProgress?: (moved: number, size: number) => void;
  cancelled?: () => boolean;
  waitForConnection?: () => Promise<void>;
  onWaiting?: (waiting: boolean) => void;
};

/**
 * Give a file to the computer piece by piece: `put` sends one and resolves
 * with the computer's answer. A piece that got no answer (ConnectionError) is
 * sent again once `waitForConnection` resolves; an error the computer sent back
 * stops it. Stops with DownloadCancelled once `cancelled()` says so. Resolves
 * with the answer to the last piece.
 */
export async function sendPieces<A extends { ok?: boolean; error?: string }>(reader: PieceReader, put: (piece: Outgoing) => Promise<A>, { pieceBytes = UPLOAD_CHUNK_BYTES, onProgress, cancelled = () => false, waitForConnection, onWaiting }: Following): Promise<A> {
  let offset = 0;
  for (;;) {
    if (cancelled()) throw new DownloadCancelled();
    const bytes = await reader.read(pieceBytes);
    const last = offset + bytes.length >= reader.size;
    // Nothing more to read before the end: the file got shorter.
    if (!bytes.length && !last) throw new Error(`The file changed on the ${DEVICE} while it uploaded.`);
    const piece = { offset, base64: toBase64(bytes), last };
    let answer: A;
    for (;;) {
      if (cancelled()) throw new DownloadCancelled();
      try {
        answer = await put(piece);
        break;
      } catch (err) {
        if (!(err instanceof ConnectionError) || !waitForConnection) throw err;
        onWaiting?.(true);
        try {
          await waitForConnection();
        } finally {
          onWaiting?.(false);
        }
      }
    }
    if (!answer?.ok) throw new Error(answer?.error || 'The computer did not take the file');
    offset += bytes.length;
    onProgress?.(offset, reader.size);
    if (last) return answer;
  }
}

/** Send one file to the computer, piece by piece, into `folder` of `root` as `name` (sendPieces). */
export async function sendFile(reader: PieceReader, { root, folder, name, conflict, upload }: { root: string; folder: string; name: string; conflict: UploadConflict; upload: string }, { request, ...following }: Following & { request: Request }): Promise<Uploaded> {
  const answer = await sendPieces<Answer>(reader, ({ offset, base64, last }) => request('upload-project-file-chunk', [root, folder, name, { upload, offset, base64, ...(last ? { last: true, conflict } : {}) }], { timeoutMs: CHUNK_TIMEOUT_MS }), following);
  return { relativePath: answer.relativePath ?? name, name: answer.name ?? name };
}

/** Run `fn` with a file of the phone open, read a piece at a time. */
export async function withFile<T>(uri: string, fn: (reader: PieceReader) => Promise<T>): Promise<T> {
  const handle = new File(uri).open(FileMode.ReadOnly);
  try {
    return await fn({ size: handle.size ?? 0, read: (length) => handle.readBytes(length) });
  } finally {
    try {
      handle.close();
    } catch {}
  }
}

/**
 * Upload the files picked into `folder` of `root`, one after the other, with
 * their progress in the bar. A file that fails does not stop the others;
 * Cancel stops them all, and the computer drops what came of the file on its
 * way. `done` counts the files that arrived; `uploaded` says where. `prepare`
 * runs before the first one, with the bar already on it.
 */
export function uploadFiles(root: string, folder: string, items: UploadItem[], conflict: UploadConflict, prepare?: () => Promise<void>): Promise<TransferOutcome & { uploaded: Uploaded[] }> {
  return oneTransfer(() =>
    keptAwake(async () => {
      if (prepare && items[0]) {
        showInBar(items[0].name, { upload: true, index: 1, count: items.length });
        await prepare();
      }
      const outcome = { done: 0, failed: [] as TransferOutcome['failed'], cancelled: false, uploaded: [] as Uploaded[] };
      for (const [i, item] of items.entries()) {
        if (barProgress.cancelled()) {
          outcome.cancelled = true;
          break;
        }
        showInBar(item.name, { upload: true, index: i + 1, count: items.length });
        const upload = Crypto.randomUUID();
        try {
          outcome.uploaded.push(await withFile(item.uri, (reader) => sendFile(reader, { root, folder, name: item.name, conflict, upload }, { request, ...barProgress })));
          outcome.done++;
        } catch (err: any) {
          if (err instanceof DownloadCancelled) {
            outcome.cancelled = true;
            request('upload-project-file-chunk', [root, folder, item.name, { upload, offset: 0, abort: true }], { timeoutMs: ABORT_TIMEOUT_MS }).catch(() => {});
            break;
          }
          outcome.failed.push({ rel: item.name, error: err?.message || String(err) });
        }
      }
      return outcome;
    }),
  );
}

const pad = (n: number) => String(n).padStart(2, '0');

/** A name for a photo the library gave none: the time, with the extension of its file. */
function photoName(uri: string): string {
  const ext = /\.[A-Za-z0-9]{1,10}$/.exec(uri)?.[0] ?? '.jpg';
  const d = new Date();
  return `photo-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}${ext}`;
}

/**
 * What the photo library shows. Its videos as they are need the permission for
 * photos on iOS, asked for before the picker opens: without it, photos alone.
 */
async function libraryMedia(videos: boolean): Promise<ImagePicker.MediaType[]> {
  if (!videos) return ['images'];
  const allowed = Platform.OS !== 'ios' || (await ImagePicker.requestMediaLibraryPermissionsAsync()).granted;
  return allowed ? ['images', 'videos'] : ['images'];
}

/**
 * Let the user pick files (the system's file picker) or photos (the photo
 * library, as they are, not made smaller; with `videos`, those too), several at
 * once. Cancelling gives an empty list. Names come cleaned for the computer (no
 * slashes).
 */
export async function pickUploads(source: UploadSource, { videos = false }: { videos?: boolean } = {}): Promise<UploadItem[]> {
  if (source === 'files') {
    // Copied to the cache, where expo-file-system reads it a piece at a time.
    const result = await DocumentPicker.getDocumentAsync({ type: '*/*', multiple: true, copyToCacheDirectory: true });
    if (result.canceled) return [];
    return result.assets.map((asset) => ({ uri: asset.uri, name: attachmentName(asset.name), size: asset.size }));
  }
  // The system photo picker needs no permission for photos.
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: await libraryMedia(videos),
    allowsMultipleSelection: true,
    selectionLimit: 0,
    quality: 1,
    // The photo's own file (HEIC from an iPhone stays HEIC), not a JPEG made from it.
    preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Current,
  });
  if (result.canceled) return [];
  return result.assets.map((asset) => ({ uri: asset.uri, name: attachmentName(asset.fileName || photoName(asset.uri)), size: asset.fileSize }));
}
