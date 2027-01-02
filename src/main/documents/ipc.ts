// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The channels of the documents (src/common/ipc/documents-api.d.ts). Every argument comes from a page and is looked at here.
import type { DocumentSaveRequest } from '../../common/ipc/documents-api';
import type { IpcMainLike } from '../ipc/handler-types';
import { saveDocument, saveDocumentBeside } from './save';

const isText = (value: unknown): value is string => typeof value === 'string' && value !== '';

function requestOf(value: unknown): DocumentSaveRequest | null {
  const request = value as Partial<DocumentSaveRequest> | null;
  if (!request || !isText(request.filePath) || !(request.bytes instanceof Uint8Array) || !(request.base instanceof Uint8Array)) return null;
  return Array.isArray(request.changes) ? (request as DocumentSaveRequest) : null;
}

const WRONG = { ok: false, error: 'The request is missing or wrong' } as const;

export function registerDocuments(ipcMain: Pick<IpcMainLike, 'handle'>, dataDir: string): void {
  ipcMain.handle('save-document', (_event: unknown, value: unknown) => {
    const request = requestOf(value);
    return request ? saveDocument(dataDir, request) : WRONG;
  });
  ipcMain.handle('save-document-beside', (_event: unknown, filePath: unknown, bytes: unknown) => (isText(filePath) && bytes instanceof Uint8Array ? saveDocumentBeside(filePath, bytes) : WRONG));
}
