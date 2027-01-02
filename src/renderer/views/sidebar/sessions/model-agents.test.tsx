// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The list by agent: whose the sessions are, the order the agents stand in, and which start folded.
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { fakeEnv, sessionData } from './sessions-fixtures.scenarios';

vi.mock('./env', async () => ({ env: (await import('./sessions-fixtures.scenarios')).fakeEnv }));

import { agentsModel } from './model-agents';
import type { SessionsModel } from './model-types';

const at = (day: number): string => `2026-06-${day}T11:00:00.000Z`;
const folder = (projectPath: string, ...sessions: ReturnType<typeof sessionData>[]) => ({ projectPath, sessions });
const byA = { agentId: 'a 1', agentName: 'Reviewer' };
const byB = { agentId: 'b', agentName: 'Tester' };
const all = () => [folder('/work/shop', sessionData('s1', { ...byA, modified: at(10) }), sessionData('s2', { modified: at(15) })), folder('/work/api', sessionData('s3', { ...byB, modified: at(14) }), sessionData('s4', { ...byA, modified: at(12) }))];
const shape = ({ agents }: SessionsModel) => (agents ?? []).map(({ id, name, list }) => [id, name, [...list.visible, ...list.older].map((item) => item.id)]);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-06-15T12:00:00.000Z'));
  fakeEnv.reset();
  return () => vi.useRealTimers();
});

describe('agentsModel', () => {
  test('each agent has its sessions from every folder, the one that worked last first, and those of no agent are last', () => {
    const model = agentsModel(all(), true);
    expect(shape(model)).toEqual([
      ['agent-b', 'Tester', ['si-s3']],
      ['agent-a_1', 'Reviewer', ['si-s4', 'si-s1']],
      ['no-agent', 'No agent', ['si-s2']],
    ]);
    expect([model.folders, model.flat]).toEqual([null, null]);
    expect(model.shown).toHaveLength(4);
  });

  test('an agent keeps its place until the list is sorted again, and those of no agent stay last', () => {
    const first = agentsModel(all(), true);
    fakeEnv.sortedOrder = first.sortedOrder;
    const later = all();
    later[0]?.sessions.push(sessionData('s5', { ...byA, modified: at(15) }));
    expect(shape(agentsModel(later, false)).map(([id]) => id)).toEqual(['agent-b', 'agent-a_1', 'no-agent']);
    expect(shape(agentsModel(later, true)).map(([id]) => id)).toEqual(['agent-a_1', 'agent-b', 'no-agent']);
  });

  test('an agent whose sessions the filters leave out is not listed', () => {
    fakeEnv.sessionListPrefs = { ...fakeEnv.sessionListPrefs, pinned: 'pinned' };
    const projects = [folder('/work/shop', sessionData('s1', { ...byA, starred: 1 }), sessionData('s2', { ...byB }))];
    expect(agentsModel(projects, true).agents?.map(({ agentId }) => agentId)).toEqual(['a 1']);
  });

  test('an agent that has been still for long starts folded', () => {
    const projects = [folder('/work/shop', sessionData('s1', { ...byA, modified: '2025-01-01T00:00:00.000Z' }), sessionData('s2', { ...byB, modified: at(15) }))];
    expect(agentsModel(projects, true).agents?.map(({ agentId, collapsed }) => [agentId, collapsed])).toEqual([
      ['b', false],
      ['a 1', true],
    ]);
  });

  test('nothing to show makes no group', () => {
    expect(agentsModel([], true).agents).toEqual([]);
  });
});
