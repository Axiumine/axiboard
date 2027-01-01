// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A file with the unsaved text kept for it. The draft of a file that is gone, or that is no text any more, still opens:
// what was typed is never lost.
import type { Link } from '../../link/link';
import { EMPTY_VERSION, openDocument, refPath, type FileRef, type OpenedDocument } from './document';
import { readDraft, type Draft } from './editor-drafts';
import { UNREAD_VERSION } from './use-editor';

interface Loaded {
  readonly document: OpenedDocument;
  readonly draft: Draft | null;
}

/** An engine with no draft store, or one that cannot be asked, opens the file alone. */
const draftOf = (link: Link, ref: FileRef): Promise<Draft | null> => readDraft(link, refPath(ref)).catch(() => null);

export async function loadFile(link: Link, ref: FileRef, { create = false }: { create?: boolean } = {}): Promise<Loaded> {
  const draft = await draftOf(link, ref);
  if (!draft) return { document: await openDocument(link, ref, { create }), draft };
  const document = await openDocument(link, ref, { create }).catch((): OpenedDocument => ({ kind: 'text', content: draft.base, version: EMPTY_VERSION, missing: true }));
  // No text to edit now: the draft's is shown, and a save asks before it writes over the file.
  return { document: document.kind === 'refused' ? { kind: 'text', content: draft.base, version: UNREAD_VERSION } : document, draft };
}
