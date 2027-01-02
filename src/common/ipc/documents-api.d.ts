// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What an editor of documents asks of the main process (src/main/documents).
import type { DocumentChange } from '../../../shared/src/document-protocol';

export interface DocumentSaveRequest {
  filePath: string;
  /** The document as the editor writes it. */
  bytes: Uint8Array;
  /** The document as it was read, which the user's changes started from. */
  base: Uint8Array;
  /** The version the file must still have to be written over. */
  expectedVersion?: string | undefined;
  changes: DocumentChange[];
  password?: string | undefined;
  /** Write a copy beside the file, whatever the file holds now. */
  asCopy?: boolean;
}

export type DocumentSaveAnswer =
  | {
      ok: true;
      path: string;
      version: string;
      /** A copy was written, and the file is as it was. */
      copied: boolean;
      /** What writing over the file would have lost. */
      losses: string[];
    }
  | { ok: false; error: string; code?: 'CHANGED'; version?: string };

export interface DocumentsApi {
  saveDocument(request: DocumentSaveRequest): Promise<DocumentSaveAnswer>;
  saveDocumentBeside(filePath: string, bytes: Uint8Array): Promise<DocumentSaveAnswer>;
  /** Told so the window and the app ask before they close (src/main/app/unsaved-close.ts). */
  setDocumentsUnsaved(unsaved: boolean): void;
  onDocumentsCloseAsked(callback: () => void): () => void;
  answerDocumentsClose(answer: 'asking' | boolean): void;
}
