// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a host tells a viewer panel about a save (save-answer.ts): that the file changed on disk, so that the panel asks,
// any other failure shown, and the version of what was written.
import { describe, expect, test, vi } from 'vitest';
import { saveRefused, saveWritten } from './save-answer';
import { callsOf } from '../../../../testing/must';

describe('saveRefused', () => {
  test('a file that changed on disk is told to the panel, with what main said of it, and nothing is shown', () => {
    const show = vi.fn();
    expect(saveRefused({ ok: false, code: 'CHANGED', error: 'The file changed on the computer', version: 'now' }, show, 'Could not save.'))
      .toEqual({ ok: false, code: 'CHANGED', error: 'The file changed on the computer' });
    expect(saveRefused({ ok: false, code: 'CHANGED' }, show, 'Could not save.')).toEqual({ ok: false, code: 'CHANGED' });
    expect(show).not.toHaveBeenCalled();
  });

  test('any other failure is shown, with its words or the fallback, and the panel is only told it failed', () => {
    const show = vi.fn();
    expect(saveRefused({ ok: false, error: 'Disk full' }, show, 'Could not save.')).toEqual({ ok: false });
    expect(saveRefused({ ok: false }, show, 'Could not save.')).toEqual({ ok: false });
    expect(saveRefused(null, show, 'Could not save.')).toEqual({ ok: false });
    expect(callsOf(show)).toEqual([['Disk full'], ['Could not save.'], ['Could not save.']]);
  });
});

describe('saveWritten', () => {
  test('the version of what was written goes back to the panel, when main said it', () => {
    expect(saveWritten({ ok: true, version: 'abc' })).toEqual({ ok: true, version: 'abc' });
    expect(saveWritten({ ok: true })).toEqual({ ok: true });
  });
});
