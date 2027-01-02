// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The documents of this window with changes that are not saved. A document is binary and can be large, so its draft is in
// memory alone: it outlives a closed tab or a page drawn again, and the window and the app ask about it before they go
// (src/main/app/unsaved-close.ts).
import type { DocumentSaveAnswer, DocumentSaveRequest } from '../../common/ipc/documents-api';

export type DocumentDraft = DocumentSaveRequest & { name: string };

/** A viewer that shows a document: it may hold a change its draft does not have yet. */
export interface LiveDocument {
  readonly changed: boolean;
  flush(): Promise<void>;
}

const drafts = new Map<string, DocumentDraft>();
const live = new Set<LiveDocument>();
let listening = false;

/** window.api: a window that is going, or a test's world, may lack a member. */
const api = (): Partial<Window['api']> => window.api;

const anyUnsaved = (): boolean => drafts.size > 0 || [...live].some((document) => document.changed);

export function tellUnsaved(): void {
  api().setDocumentsUnsaved?.(anyUnsaved());
}

export const draftOf = (filePath: string): DocumentDraft | undefined => drafts.get(filePath);

export function keepDraft(draft: DocumentDraft): void {
  drafts.set(draft.filePath, draft);
  tellUnsaved();
}

export function dropDraft(filePath: string): void {
  drafts.delete(filePath);
  tellUnsaved();
}

/** Save what a draft holds: over its file, or as a copy. The draft goes when it was written. */
export async function saveDraft(draft: DocumentDraft, asCopy = false): Promise<DocumentSaveAnswer> {
  const answer = await window.api.saveDocument({ ...draft, asCopy });
  if (answer.ok) dropDraft(draft.filePath);
  return answer;
}

/** Save, Don't Save or Cancel, for one document. False keeps the window. */
async function settleOne(draft: DocumentDraft): Promise<boolean> {
  const choice = await window.api.confirmUnsavedChanges(draft.name);
  if (choice === 'cancel') return false;
  if (choice === 'discard') dropDraft(draft.filePath);
  else if (choice === 'save') return (await saveDraft(draft)).ok;
  return true;
}

async function settle(): Promise<boolean> {
  for (const document of live) await document.flush();
  for (const draft of [...drafts.values()]) if (!(await settleOne(draft))) return false;
  return true;
}

function listen(): void {
  if (listening) return;
  listening = true;
  api().onDocumentsCloseAsked?.(() => {
    window.api.answerDocumentsClose('asking');
    void settle().then(
      (goes) => window.api.answerDocumentsClose(goes),
      () => window.api.answerDocumentsClose(false),
    );
  });
}

export function addLiveDocument(document: LiveDocument): void {
  live.add(document);
  listen();
}

export function removeLiveDocument(document: LiveDocument): void {
  live.delete(document);
  tellUnsaved();
}
