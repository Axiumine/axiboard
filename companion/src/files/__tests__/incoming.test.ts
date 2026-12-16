// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it } from '@jest/globals';

import { localFileHref, localFileRedirect, noteOpened, openedRecently } from '../incoming';

const uri = 'content://com.android.providers.downloads.documents/document/12';

describe('a file another app opens Axiboard with', () => {
  it('a content uri goes to the local file screen', () => {
    expect(localFileRedirect(uri)).toBe('/local-file?uri=content%3A%2F%2Fcom.android.providers.downloads.documents%2Fdocument%2F12');
    expect(localFileHref('file:///private/var/Inbox/a.md')).toBe('/local-file?uri=file%3A%2F%2F%2Fprivate%2Fvar%2FInbox%2Fa.md');
  });

  it('a pairing link is left to the router', () => {
    expect(localFileRedirect('axiboard://pair?d=abc')).toBeNull();
    expect(localFileRedirect('/project/1')).toBeNull();
  });

  it('a launch document the router already opened is not opened twice', () => {
    const other = 'content://example/doc/2';
    expect(openedRecently(other, 0)).toBe(false);
    noteOpened(other, 1000);
    expect(openedRecently(other, 2000)).toBe(true);
    expect(openedRecently(other, 7001)).toBe(false);
  });
});
