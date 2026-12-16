// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it, jest } from '@jest/globals';

import { describeDocument, documentsAvailable, readDocumentText, resolveDocument, takeLaunchDocument, writeDocumentText } from '..';

// A build without the native module (Expo Go, or an app built before it): nothing opens, nothing breaks.
jest.mock('expo', () => ({ requireOptionalNativeModule: () => null }));

describe('the documents other apps open Axiboard with', () => {
  it('without the native module nothing is opened and nothing breaks', async () => {
    expect(documentsAvailable).toBe(false);
    expect(takeLaunchDocument()).toBeNull();
    await expect(readDocumentText('content://x/1', 10)).rejects.toMatchObject({ code: 'UNAVAILABLE' });
    await expect(writeDocumentText('content://x/1', 'a')).rejects.toMatchObject({ code: 'UNAVAILABLE' });
    await expect(describeDocument('content://x/1')).rejects.toMatchObject({ code: 'UNAVAILABLE' });
    expect(await resolveDocument({ uri: 'content://x/1', bookmark: null })).toBeNull();
  });
});
