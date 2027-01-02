// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The menu of an agent away from its page, as on its name in the session map.
import { beforeEach, expect, test, vi } from 'vitest';

vi.mock('./agents-page', () => ({ openAgentPage: vi.fn(), pickAgent: vi.fn() }));
vi.mock('./ExportDialog', () => ({ openExportDialog: vi.fn() }));
vi.mock('./RepositoryShareDialog', () => ({ openRepositoryShare: vi.fn() }));
vi.mock('./agent-changes', () => ({ deleteAgent: vi.fn(), duplicateAgent: vi.fn(), setAgentStatus: vi.fn() }));
vi.mock('./agent-actions', () => ({ startOrTell: vi.fn(), startProjects: () => projects, targetOf: (project: { root: string; id: string }) => ({ projectPath: project.root, projectId: project.id }) }));

import { agentRow } from '../../../../testing/agent-page-kit';
import { must } from '../../../../testing/must';
import type { MenuItem } from '../../ui/context-menu';
import { openExportDialog } from './ExportDialog';
import { startOrTell } from './agent-actions';
import { deleteAgent, duplicateAgent, setAgentStatus } from './agent-changes';
import { agentMenuItems } from './agent-page-menu';
import { openAgentPage } from './agents-page';
import { agentsData } from './agents-view-state';
import { REPOSITORY_WORDS } from './repository-words';
import { openRepositoryShare } from './RepositoryShareDialog';

const projects: { id: string; name: string; root: string }[] = [];
const row = agentRow();
const labels = (items: readonly MenuItem[]): unknown[] => items.map(({ head, label, sep }) => head ?? label ?? (sep ? '—' : ''));
const item = (items: readonly MenuItem[], label: string): MenuItem => must(items.find((one) => one.label === label));

beforeEach(() => {
  vi.clearAllMocks();
  projects.splice(0, projects.length, { id: 'p1', name: 'Fernwood Shop', root: '/work/shop' });
  agentsData.set({ status: 'ready', rows: [row], error: '' });
});

test('it starts a session in a project, opens the agent, and has what its page has', () => {
  const items = agentMenuItems(row.id);
  expect(labels(items)).toEqual([row.name, 'New session', 'Open agent', '—', 'Duplicate', 'Export…', REPOSITORY_WORDS.share, 'Archive', '—', 'Delete…']);
  const [start] = must(item(items, 'New session').submenu);
  const first = typeof start === 'object' && start ? start : null;
  expect(first?.label).toBe('Fernwood Shop');
  first?.onClick?.();
  expect(startOrTell).toHaveBeenCalledWith(row, { projectPath: '/work/shop', projectId: 'p1' });
  for (const label of ['Open agent', 'Duplicate', 'Export…', REPOSITORY_WORDS.share, 'Archive', 'Delete…']) item(items, label).onClick?.();
  expect(openAgentPage).toHaveBeenCalledWith(row.id);
  expect(duplicateAgent).toHaveBeenCalledWith(row.id);
  expect(openExportDialog).toHaveBeenCalledWith(row);
  expect(openRepositoryShare).toHaveBeenCalledWith({ what: 'agent', id: row.id, name: row.name }, { opener: null });
  expect(setAgentStatus).toHaveBeenCalledWith(row.id, 'archived');
  expect(deleteAgent).toHaveBeenCalledWith(row);
});

test('with no project, or an agent that cannot start, it says why no session starts', () => {
  projects.length = 0;
  expect(item(agentMenuItems(row.id), 'New session')).toMatchObject({ disabled: true, hint: '' });
  projects.push({ id: 'p1', name: 'Fernwood Shop', root: '/work/shop' });
  agentsData.set({ status: 'ready', rows: [agentRow({ status: 'archived' })], error: '' });
  const items = agentMenuItems(row.id);
  expect(item(items, 'New session')).toMatchObject({ disabled: true });
  expect(item(items, 'New session').hint).toBeTruthy();
  item(items, 'Unarchive').onClick?.();
  expect(setAgentStatus).toHaveBeenCalledWith(row.id, 'active');
});

test('an agent that was deleted has none', () => {
  expect([agentMenuItems('gone'), agentMenuItems(null)]).toEqual([[], []]);
});
