// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it } from '@jest/globals';

const app = require('../../../app.json').expo;

describe('the app offers to open Markdown files', () => {
  it('on Android, as a viewer of text/markdown', () => {
    const filter = app.android.intentFilters.find((f: any) => f.action === 'VIEW' && f.data.some((d: any) => d.mimeType === 'text/markdown'));
    expect(filter).toBeTruthy();
    expect(filter.category).toContain('DEFAULT');
    expect(filter.data.some((d: any) => d.scheme === 'content')).toBe(true);
  });

  it('on iOS, as an alternate editor of Markdown documents opened in place', () => {
    const [docType] = app.ios.infoPlist.CFBundleDocumentTypes;
    expect(docType.LSItemContentTypes).toContain('net.daringfireball.markdown');
    expect(docType.LSHandlerRank).toBe('Alternate');
    expect(app.ios.infoPlist.LSSupportsOpeningDocumentsInPlace).toBe(true);
    expect(app.ios.infoPlist.UTImportedTypeDeclarations[0].UTTypeIdentifier).toBe('net.daringfireball.markdown');
  });
});
