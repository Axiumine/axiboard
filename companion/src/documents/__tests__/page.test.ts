// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it } from '@jest/globals';

import { documentMessage, fileScripts } from '../page';

describe('the page that shows a document', () => {
  it('is handed the file in pieces, then told to open it', () => {
    const base64 = 'QUJD'.repeat(200_000);
    const scripts = fileScripts(base64);
    expect(scripts).toHaveLength(3);
    const given: string[] = [];
    let opened = 0;
    const window = { ax: { add: (piece: string) => given.push(piece), open: () => opened++ } };
    for (const script of scripts) new Function('window', script)(window);
    expect([given.join('') === base64, opened]).toEqual([true, 1]);
    expect(() => fileScripts('"); alert(1); ("')).toThrow('Not a file');
  });

  it('is heard only when it says one of its three things', () => {
    expect(documentMessage('{"type":"shown","pages":3}')).toEqual({ type: 'shown', pages: 3 });
    expect(documentMessage('{"type":"ready"}')).toEqual({ type: 'ready' });
    expect(documentMessage('{"type":"failed","message":"no"}')).toEqual({ type: 'failed', message: 'no' });
    expect(documentMessage('{"type":"run"}')).toBeNull();
    expect(documentMessage('nothing')).toBeNull();
  });
});
