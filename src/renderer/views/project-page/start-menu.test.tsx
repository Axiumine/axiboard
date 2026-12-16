// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// start-menu.ts: the menu that starts a session on a phase, an item or a todo of the plan, under the project or one of its tracks.
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { must } from '../../../../testing/must';

const bags = await vi.hoisted(async () => {
  const { spyBag } = await import('../../../../testing/spy-bag');
  return { call: spyBag('showContextMenu'), own: spyBag('startItemRows'), more: spyBag('launchNewSession', 'launchTargetFor', 'resolveDefaultSessionOptions') };
});

vi.mock('./shell-page', () => ({ call: bags.call }));
vi.mock('./tabs-calls', () => ({ own: bags.own }));
vi.mock('./tabs-page', () => ({ more: bags.more }));

import { LAUNCH_CLIS, harnessLabel } from '../../ui/utils';
import type { MenuItem } from '../../ui/context-menu';
import { showStartItemMenu, startItemRows } from './start-menu';
import type { ShellProject } from './shell-state';

const { call, own, more } = bags;
const planItem = { file: 'plan', itemText: 'Build' };
const project = { id: 'p1', tracks: [{ id: 't1', name: 'Alpha', status: 'open' }, { id: 't2', name: 'Beta', status: 'done' }, { id: 't3', name: 'Gamma' }] } as unknown as ShellProject;

beforeEach(() => {
  vi.resetAllMocks();
});

describe('startItemRows', () => {
  test('has one row for each CLI, named and with its icon', () => {
    const rows = startItemRows(project, null, 'prompt', planItem);
    expect(rows.map(row => row.label)).toEqual(LAUNCH_CLIS.map(harnessLabel));
    expect(rows.every(row => row.icon.length > 0)).toBe(true);
    expect(more.launchTargetFor).toHaveBeenCalledWith(project, null);
  });

  test('a row starts a session of its CLI, with the prompt and the plan item, on the target', async () => {
    const target = { projectPath: '/demo' };
    const options: Record<string, unknown> = { model: 'm' };
    more.launchTargetFor.mockReturnValue(target);
    more.resolveDefaultSessionOptions.mockResolvedValue(options);
    const rows = startItemRows(project, null, 'prompt', planItem);
    await must(rows[0]).onClick();
    expect(more.resolveDefaultSessionOptions).toHaveBeenCalledWith(target);
    expect(more.launchNewSession).toHaveBeenCalledWith(target, { model: 'm', runtime: LAUNCH_CLIS[0], initialPrompt: 'prompt', planItem });
  });
});

describe('showStartItemMenu', () => {
  const anchor = document.createElement('button');
  const rowsOf = (label: string) => [{ label }];

  test('offers the CLIs for the project, then each open track with its own CLIs', () => {
    own.startItemRows.mockImplementation((_project: unknown, track: { name: string } | null) => rowsOf(track ? `in ${track.name}` : 'plain'));
    showStartItemMenu(project, 'plan', 'Build', 'prompt', anchor);
    const [items, position] = must(call.showContextMenu.mock.calls[0]) as [MenuItem[], { anchor: Element }];
    expect(position).toEqual({ anchor });
    expect(own.startItemRows).toHaveBeenCalledWith(project, null, 'prompt', planItem);
    expect(items.map(item => item.head ?? item.label ?? (item.sep ? '-' : ''))).toEqual(['Start a session on this', 'plain', '-', 'In a track', 'Alpha', 'Gamma']);
    expect(items[4]?.submenu).toEqual([{ label: 'in Alpha' }]);
    expect(own.startItemRows).toHaveBeenCalledWith(project, project.tracks?.[0], 'prompt', planItem);
  });

  test('a project with no open track, or no tracks at all, has no track section', () => {
    own.startItemRows.mockReturnValue([]);
    showStartItemMenu({ id: 'p2', tracks: [{ id: 't2', name: 'Beta', status: 'done' }] } as unknown as ShellProject, 'todos', 'Call', 'p', anchor);
    showStartItemMenu({ id: 'p3' } as unknown as ShellProject, 'todos', 'Call', 'p', anchor);
    for (const [items] of call.showContextMenu.mock.calls as Array<[MenuItem[]]>) {
      expect(items).toEqual([{ head: 'Start a session on this' }]);
    }
  });
});
