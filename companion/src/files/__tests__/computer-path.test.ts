// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it } from '@jest/globals';

import { shellQuote } from '@/sessions/attachments';
import { baseName, isFullPath, joinPath, parentOf } from '../computer-path';

describe('paths of the computer', () => {
  it('of macOS and Linux split on / only: a \\ is part of a name', () => {
    expect(baseName('/home/demo/app')).toBe('app');
    expect(baseName('/home/demo/odd\\name')).toBe('odd\\name');
    expect(baseName('/')).toBe('/');
    expect(parentOf('/home/demo/app')).toBe('/home/demo');
    expect(parentOf('/home')).toBe('/');
    expect(joinPath('/home/demo/', 'src/app.ts')).toBe('/home/demo/src/app.ts');
    expect(joinPath('/home/demo', '')).toBe('/home/demo');
  });

  it('of Windows split on both, and are joined as Windows writes them', () => {
    expect(baseName('C:\\work\\app')).toBe('app');
    expect(baseName('C:/work/app')).toBe('app');
    expect(baseName('C:\\')).toBe('C:\\');
    expect(parentOf('C:\\work\\app')).toBe('C:\\work');
    expect(parentOf('C:\\work')).toBe('C:\\');
    expect(parentOf('C:\\')).toBe('C:\\');
    expect(joinPath('C:\\work', 'src/ui/App.tsx')).toBe('C:\\work\\src\\ui\\App.tsx');
    expect(joinPath('C:\\', 'work')).toBe('C:\\work');
  });

  it('are full as the same computer writes them', () => {
    expect(isFullPath('/home/demo')).toBe(true);
    expect(isFullPath('D:\\work')).toBe(true);
    expect(isFullPath('work')).toBe(false);
    expect(isFullPath('/work', 'C:\\work')).toBe(false);
    expect(isFullPath('D:\\work', 'C:\\work')).toBe(true);
  });

  it('are pasted in a session as its shell reads them', () => {
    expect(shellQuote('/tmp/a b.png')).toBe("'/tmp/a b.png'");
    expect(shellQuote('C:\\Users\\demo\\a.png')).toBe('C:\\Users\\demo\\a.png');
    expect(shellQuote('C:\\Users\\Demo User\\a.png')).toBe('"C:\\Users\\Demo User\\a.png"');
  });
});
