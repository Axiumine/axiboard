// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the tests of the squads on a device share: two squads, a small catalog, and a computer that answers for them.
import { computer, profile, row } from '@/agents/testing/roster-words';
import type { SquadMemberRow, SquadRow } from '@axiboard/shared/agent-squads';

export const member = (id: string, name: string, over: Partial<SquadMemberRow> = {}): SquadMemberRow => ({ agent: id, part: '', slug: id, name, role: `What ${name} does`, problem: '', ...over }) as SquadMemberRow;

export const squad = (over: Partial<SquadRow> = {}): SquadRow => ({
  id: 'bug-squad',
  name: 'Bug squad',
  purpose: 'Finds and fixes',
  how: 'In turn.',
  origin: 'default',
  members: [member('debugger', 'Debugger', { part: 'Finds why' }), member('tester', 'Tester')],
  sessions: 2,
  usedBy: [],
  problem: '',
  ...over,
});

export const MINE = squad({ id: 'mine', name: 'My squad', purpose: 'Does my things', origin: 'own', problem: 'An agent has its name.' });
export const CHANGED = squad({ id: 'docs-squad', name: 'Docs squad', purpose: 'Writes', origin: 'changed' });

const ready = (id: string, name: string, area: string) => ({ id, name, area, role: `What ${name} does`, icon: 'list', color: 'green', skills: [] });

export function withSquads(over: Record<string, (params: any[]) => unknown> = {}): void {
  computer({
    'get-agent-squads': () => ({ squads: [squad(), CHANGED, MINE], changedDefaults: 1, leadCli: 'claude' }),
    'get-agent-catalog': () => ({
      areas: [
        { id: 'code', name: 'Code' },
        { id: 'money', name: 'Money' },
      ],
      agents: [ready('debugger', 'Debugger', 'code'), ready('tester', 'Tester', 'code'), ready('analyst', 'Analyst', 'money')],
    }),
    'get-agent-profiles': () => [row({ id: 'o1', slug: 'writer', name: 'Draft writer', role: 'Writes drafts' }), row({ id: 't1', slug: 'tester', name: 'My tester', catalogId: 'tester', callable: false })],
    'get-changed-agents': () => ['t1'],
    'save-agent-squad': () => ({ id: 'made' }),
    'duplicate-agent-squad': () => ({ id: 'copy' }),
    'delete-agent-squad': () => ({ ok: true }),
    'restore-agent-squad': () => ({ ok: true }),
    'restore-default-squads': () => ({ ok: true }),
    'restore-default-agents': () => ({ restored: 1 }),
    'restore-default-agent': () => profile(),
    'adopt-catalog-agent': () => profile({ id: 'p9' }),
    'update-agent-profile': () => profile(),
    'get-agents-file': () => ({ text: '{"squads":[]}', count: 3 }),
    ...over,
  });
}
