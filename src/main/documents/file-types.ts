// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The files that open as documents in the viewer: their kinds, the page that draws each, and what cannot be read of them.

export type DocumentType = 'pdf' | 'docx' | 'xlsx' | 'pptx';

export type Unreadable = 'password' | 'damaged' | 'too-large';

interface Kind {
  extensions: readonly string[];
  mime: string;
}

const OOXML = 'application/vnd.openxmlformats-officedocument';
// .csv and .tsv stay text. The variants with templates and macros are the same files; macros are never run.
const KINDS: Readonly<Record<DocumentType, Kind>> = {
  pdf: { extensions: ['.pdf'], mime: 'application/pdf' },
  docx: { extensions: ['.docx', '.dotx', '.docm'], mime: `${OOXML}.wordprocessingml.document` },
  xlsx: { extensions: ['.xlsx', '.xltx', '.xlsm'], mime: `${OOXML}.spreadsheetml.sheet` },
  pptx: { extensions: ['.pptx', '.ppsx', '.potx', '.pptm'], mime: `${OOXML}.presentationml.presentation` },
};

const TYPES: ReadonlyMap<string, DocumentType> = new Map(Object.entries(KINDS).flatMap(([type, { extensions }]) => extensions.map((extension) => [extension, type as DocumentType])));

export const DOCUMENT_EXTENSIONS: readonly string[] = [...TYPES.keys()];

/** The page of out/renderer that draws a kind; a kind with none is not drawn yet. */
export const DOCUMENT_PAGES: Readonly<Record<string, string>> = { pdf: 'document-pdf.html', docx: 'document-word.html', pptx: 'pptx-preview.html' };

export const documentType = (extension: string): DocumentType | undefined => TYPES.get(extension);

export const isDocumentType = (type: string): type is DocumentType => Object.hasOwn(KINDS, type);

export const documentMime = (type: DocumentType): string => KINDS[type].mime;

/** The head of an OLE compound file: what an Office file with a password is. */
const OLE = Buffer.from([0xd0, 0xcf, 0x11, 0xe0]);
const PDF_HEAD_WITHIN = 1024;

/** Why the bytes are not the document their name says, or null. A PDF's password is asked by its page. */
export function unreadableDocument(type: DocumentType, bytes: Buffer): Unreadable | null {
  if (type === 'pdf') return bytes.subarray(0, PDF_HEAD_WITHIN).includes('%PDF-') ? null : 'damaged';
  if (bytes.subarray(0, OLE.length).equals(OLE)) return 'password';
  return bytes.subarray(0, 2).toString('latin1') === 'PK' ? null : 'damaged';
}
