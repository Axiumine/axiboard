// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The members of window.api for the documents edited in Axiboard, a part of API_TABLE (api-table.ts). Their types are in
// documents-api.d.ts.

export const DOCUMENTS_TABLE = {
  saveDocument: { kind: 'invoke', channel: 'save-document', args: ['request'] },
  saveDocumentBeside: { kind: 'invoke', channel: 'save-document-beside', args: ['filePath', 'bytes'] },
} as const;
