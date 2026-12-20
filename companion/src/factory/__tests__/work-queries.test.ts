// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it, jest } from '@jest/globals';

import { fileReader } from '../work-queries';

describe('fileReader', () => {
  it('asks for the names of a job\'s files, or the text of one, and the end of it only with a tail', async () => {
    const call = jest.fn<(method: 'read-factory-job-file', params: unknown[]) => Promise<{ names: string[]; text: string | null }>>().mockResolvedValue({ names: ['spec.md'], text: 'x' });
    const read = fileReader('p1', 'j1', call);
    expect(await read('')).toEqual({ names: ['spec.md'], text: 'x' });
    await read('build.log', 500);
    expect(call.mock.calls).toEqual([
      ['read-factory-job-file', ['p1', 'j1', '']],
      ['read-factory-job-file', ['p1', 'j1', 'build.log', { tail: 500 }]],
    ]);
  });

  it('answers the computer\'s refusal and a call that failed as an error, not a throw', async () => {
    expect(await fileReader('p1', 'j1', () => Promise.reject(new Error('This job is gone.')))('')).toEqual({ error: 'This job is gone.' });
    expect(await fileReader('p1', 'j1', () => Promise.reject('plain'))('')).toEqual({ error: 'plain' });
  });
});
