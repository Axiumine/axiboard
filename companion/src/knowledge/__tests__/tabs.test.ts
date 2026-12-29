// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { expect, test } from '@jest/globals';

import { KNOWLEDGE_VIEWS, parseKnowledgeView, parseTab, PROJECT_TABS } from '@/projects/tabs';

test('the project page has the queue between Git and Factory, then Activity and Node Knowledge, and Env right before Settings', () => {
  const keys = PROJECT_TABS.map((t) => t.key);
  expect(keys.indexOf('queue')).toBe(keys.indexOf('hg') + 1);
  expect(keys.indexOf('factory')).toBe(keys.indexOf('queue') + 1);
  expect(keys.indexOf('hg')).toBe(keys.indexOf('git') + 1);
  expect(keys.indexOf('activity')).toBe(keys.indexOf('factory') + 1);
  expect(keys.indexOf('knowledge')).toBe(keys.indexOf('activity') + 1);
  expect(keys.indexOf('env')).toBe(keys.indexOf('knowledge') + 1);
  expect(keys.indexOf('settings')).toBe(keys.indexOf('env') + 1);
  expect(parseTab('knowledge')).toBe('knowledge');
  expect(parseTab('env')).toBe('env');
});

test('the phone has every view of the desktop but the Lens', () => {
  expect(KNOWLEDGE_VIEWS.map((v) => v.key)).toEqual(['overview', 'search', 'trace', 'impact', 'query', 'adr', 'coverage', 'compare', 'settings']);
  expect(parseKnowledgeView('lens')).toBe('overview');
  expect(parseKnowledgeView('trace')).toBe('trace');
});
