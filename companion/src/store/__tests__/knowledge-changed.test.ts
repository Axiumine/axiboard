// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it } from '@jest/globals';

import { factoryChangedKey, knowledgeChangedKeys } from '../connection';

describe('knowledgeChangedKeys', () => {
  it('a project\'s change reads that project\'s Node Knowledge again', () => {
    expect(knowledgeChangedKeys({ projectId: 'p1', reason: 'job' })).toEqual([['knowledge', 'p1'], ['knowledge-data', 'p1']]);
  });

  it('a change of CBM\'s settings or program also reads Settings › Node Knowledge again', () => {
    const all = [['knowledge'], ['knowledge-data'], ['knowledge-config'], ['knowledge-binary']];
    for (const reason of ['config', 'binary', 'download', 'latest']) {
      expect(knowledgeChangedKeys({ projectId: null, reason })).toEqual(all);
    }
    expect(knowledgeChangedKeys(undefined)).toEqual(all);
  });
});

describe('factoryChangedKey', () => {
  it('reads one project\'s factory again for its id, and every project\'s without one', () => {
    expect(factoryChangedKey('p1')).toEqual(['factory', 'p1']);
    expect(factoryChangedKey(undefined)).toEqual(['factory']);
    expect(factoryChangedKey('')).toEqual(['factory']);
    expect(factoryChangedKey({ projectId: 'p1' })).toEqual(['factory']);
  });
});
