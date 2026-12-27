// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it } from '@jest/globals';

import { activityChangedKey, factoryChangedKey, knowledgeChangedKeys, mergeQueueChangedKey, settingsChangedKeys } from '../connection';

describe('knowledgeChangedKeys', () => {
  it("a project's change reads that project's Node Knowledge again", () => {
    expect(knowledgeChangedKeys({ projectId: 'p1', reason: 'job' })).toEqual([
      ['knowledge', 'p1'],
      ['knowledge-data', 'p1'],
    ]);
  });

  it("a change of CBM's settings or program also reads Settings › Node Knowledge again", () => {
    const all = [['knowledge'], ['knowledge-data'], ['knowledge-config'], ['knowledge-binary']];
    for (const reason of ['config', 'binary', 'download', 'latest']) {
      expect(knowledgeChangedKeys({ projectId: null, reason })).toEqual(all);
    }
    expect(knowledgeChangedKeys(undefined)).toEqual(all);
  });
});

describe('settingsChangedKeys', () => {
  it('a setting of the voice, such as the engine in use, also reads the engines, the models and whether one can dictate again', () => {
    expect(settingsChangedKeys({ settings: {}, changed: ['voiceEngine'] })).toEqual([['global-settings'], ['speech'], ['dictation'], ['local-model']]);
    for (const change of [{ changed: ['appTheme'] }, { changed: 'voiceEngine' }, undefined]) expect(settingsChangedKeys(change)).toEqual([['global-settings']]);
  });
});

describe('factoryChangedKey', () => {
  it("reads one project's factory again for its id, and every project's without one", () => {
    expect(factoryChangedKey('p1')).toEqual(['factory', 'p1']);
    expect(factoryChangedKey(undefined)).toEqual(['factory']);
    expect(factoryChangedKey('')).toEqual(['factory']);
    expect(factoryChangedKey({ projectId: 'p1' })).toEqual(['factory']);
  });
});

describe('activityChangedKey', () => {
  it("reads one project's activity again for its id, and every project's without one (null is what the computer sends for all)", () => {
    expect(activityChangedKey('p1')).toEqual(['activity', 'p1']);
    expect(activityChangedKey(null)).toEqual(['activity']);
    expect(activityChangedKey('')).toEqual(['activity']);
    expect(activityChangedKey({ projectId: 'p1' })).toEqual(['activity']);
  });
});

describe('mergeQueueChangedKey', () => {
  it("reads one project's queue again for its id, and every project's without one", () => {
    expect(mergeQueueChangedKey('p1')).toEqual(['merge-queue', 'p1']);
    expect(mergeQueueChangedKey(undefined)).toEqual(['merge-queue']);
    expect(mergeQueueChangedKey('')).toEqual(['merge-queue']);
    expect(mergeQueueChangedKey({ projectId: 'p1' })).toEqual(['merge-queue']);
  });
});
