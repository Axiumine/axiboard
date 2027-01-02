// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Impact view of Node Knowledge, opened from the Git tab on what was asked there.
import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';

import { asked, desktop, newDesktop, settle, show, unmountAll } from '@/agents/testing/desktop';
import { tap, valueOf } from '@/agents/testing/knowledge-actions';
import { ImpactView } from '@/components/knowledge/views';
import { useProjectUiStore } from '@/projects/ui-store';
import { openImpact } from '../open-impact';

const mockDismissTo = jest.fn();
jest.mock('expo-router', () => ({ router: { dismissTo: (to: unknown) => mockDismissTo(to) } }));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('@/components/files/MarkdownPreview', () => ({ MarkdownPreview: () => null }));
jest.mock('@/components/knowledge/ask', () => ({ AskAgent: () => null, IgnoreRules: () => null }));
jest.mock('@/store/connection', () => ({ ...jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection, onDesktopEvent: () => () => {} }));
jest.mock('@/components/Sheet', () => jest.requireActual<typeof import('@/agents/testing/knowledge-actions')>('@/agents/testing/knowledge-actions').sheet);

beforeEach(() => {
  newDesktop();
  mockDismissTo.mockClear();
  desktop.answers['knowledge-query'] = () => ({ ok: true, result: {} });
});
afterEach(unmountAll);

/** What the code graph was asked. */
const queries = () => asked('knowledge-query').map(([, folder, , args]) => [folder, args]);

it('opens on the folder and starts by itself, once', async () => {
  openImpact('p', '/work/fix', 'branch');
  expect(mockDismissTo).toHaveBeenCalledWith({ pathname: '/project/[id]', params: { id: 'p', tab: 'knowledge' } });
  expect(useProjectUiStore.getState().get('p')).toMatchObject({ knowledgeView: 'impact', knowledgeFolder: '/work/fix', knowledgeImpact: { against: 'branch', ref: '' } });
  const screen = await show(<ImpactView projectId="p" folder="/work/fix" status={{} as never} />);
  await settle();
  expect(queries()).toHaveLength(1);
  expect(queries()[0]![0]).toBe('/work/fix');
  expect(useProjectUiStore.getState().get('p').knowledgeImpact).toBeNull();
  openImpact('p', '/work/fix', 'since', 'c1');
  await settle();
  await settle();
  expect(valueOf(screen, 'Reference')).toBe('c1');
  expect(JSON.stringify(queries()[1])).toContain('c1');
  await tap(screen, 'Analyse');
  expect(queries()).toHaveLength(3);
});

it('waits to be asked when it is opened by hand', async () => {
  await show(<ImpactView projectId="q" folder="/work/shop" status={{} as never} />);
  await settle();
  expect(queries()).toEqual([]);
});
