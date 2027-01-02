// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The kinds of document a viewer shows, and which have an editor. An editor of another format adds its line to EDITORS, and
// main/project-files.ts gives its page's address.

const DOCUMENTS: ReadonlySet<string> = new Set(['pdf', 'pptx', 'docx', 'xlsx']);

export const isDocumentType = (previewType: string): boolean => DOCUMENTS.has(previewType);

/** The stylesheet of each editor's page, which the app theme repaints. */
export const EDITORS: Readonly<Record<string, { stylesheet: string }>> = {
  pdf: { stylesheet: 'document-pdf.css' },
  docx: { stylesheet: 'document-word.css' },
};

export interface EmptyDocument {
  title: string;
  detail: string;
}

const NAMES: Readonly<Record<string, string>> = { docx: 'Word document', xlsx: 'Excel workbook', pptx: 'presentation', pdf: 'PDF' };

/** What is said in the place of a document that cannot be shown. */
export function emptyDocument(previewType: string, why: string | undefined): EmptyDocument {
  const kind = NAMES[previewType] ?? 'file';
  if (why === 'password') return { title: 'This file is protected by a password', detail: 'Axiboard can’t open it. Open it in the default app, which asks you for the password.' };
  if (why === 'too-large') return { title: 'This file is too large to open here', detail: 'Axiboard opens documents up to 32 MB.' };
  if (why === 'unsupported') return { title: `Axiboard’s editor can’t open this ${kind}`, detail: 'It holds something the editor does not read. Open it in the default app; the file has not been touched.' };
  if (why === 'damaged') return { title: 'This file can’t be read', detail: `It may be damaged, or not really a ${kind}. The file has not been touched.` };
  return { title: `This is ${previewType === 'xlsx' ? 'an' : 'a'} ${kind}`, detail: 'Axiboard can’t show it yet. Open it in the default app.' };
}
