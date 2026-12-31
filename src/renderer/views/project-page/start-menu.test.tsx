// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// start-menu.ts: the menu that starts a session on a phase, an item or a todo of the plan, under the project or one of its tracks.
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { must } from '../../../../testing/must';

const bags = await vi.hoisted(async () => {
  const { spyBag } = await import('../../../../testing/spy-bag');
  return { own: spyBag('startItemRows'), more: spyBag('launchNewSession', 'launchTargetFor', 'resolveDefaultSessionOptions') };
});

const call = vi.hoisted(() => ({ showContextMenu: vi.fn<(items: MenuItem[], position: { anchor: Element }) => void>() }));
vi.mock('./shell-page', () => ({ call }));
vi.mock('./tabs-calls', () => ({ own: bags.own }));
vi.mock('./tabs-page', () => ({ more: bags.more }));
const factory = vi.hoisted(() => ({ actOnFactory: vi.fn() }));
vi.mock('../factory/marks', () => factory);
const agentic = vi.hoisted(() => ({ startOrTell: vi.fn(), openHandOver: vi.fn(), openDuelStart: vi.fn() }));
vi.mock('../agent-profiles/agent-actions', () => ({ startOrTell: agentic.startOrTell }));
vi.mock('../unattended/open', () => ({ openHandOver: agentic.openHandOver }));
vi.mock('../agent-profiles/quality-open', () => ({ openDuelStart: agentic.openDuelStart }));

import { LAUNCH_CLIS, followMenuClis, harnessLabel } from '../../ui/utils';
import type { MenuItem } from '../../ui/context-menu';
import type { AgentProfileRow } from '../../../../shared/src/agent-profile';
import { agentsData } from '../agent-profiles/agents-view-state';
import { showStartItemMenu, startItemRows } from './start-menu';
import type { ShellProject, ShellTrack } from './shell-state';
import { partly } from '../../../../testing/stand-in';

const { own, more } = bags;
const planItem = { file: 'plan', itemText: 'Build' };
const project = partly<ShellProject>({ id: 'p1', tracks: [partly<ShellTrack>({ id: 't1', name: 'Alpha', status: 'open' }), partly<ShellTrack>({ id: 't2', name: 'Beta', status: 'done' }), partly<ShellTrack>({ id: 't3', name: 'Gamma' })] });

beforeEach(() => {
  vi.resetAllMocks();
});

describe('startItemRows', () => {
  test('has one row for each CLI, named and with its icon', () => {
    const rows = startItemRows(project, null, 'prompt', planItem);
    expect(rows.map((row) => row.label)).toEqual(LAUNCH_CLIS.map(harnessLabel));
    expect(rows.every((row) => row.icon.length > 0)).toBe(true);
    expect(more.launchTargetFor).toHaveBeenCalledWith(project, null);
  });

  test('leaves out a CLI switched off in Settings', async () => {
    Object.assign(window, { api: { getHarnesses: () => Promise.resolve([{ id: 'codex', enabled: false }]), onHarnessesChanged: () => {} } });
    followMenuClis();
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
    expect(startItemRows(project, null, 'prompt', planItem).map((row) => row.label)).toEqual(['claude', 'opencode'].map(harnessLabel));
    Object.assign(window, { api: { getHarnesses: () => Promise.resolve([]), onHarnessesChanged: () => {} } });
    followMenuClis();
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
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
    showStartItemMenu(project, { kind: 'plan', itemText: 'Build', prompt: 'prompt' }, anchor);
    const [items, position] = must(call.showContextMenu.mock.calls[0]);
    expect(position).toEqual({ anchor });
    expect(own.startItemRows).toHaveBeenCalledWith(project, null, 'prompt', planItem);
    expect(items.map((item) => item.head ?? item.label ?? (item.sep ? '-' : ''))).toEqual(['Start a session on this', 'plain', '-', 'In a track', 'Alpha', 'Gamma', '-', 'Hand over tonight…', '-', 'Try with two agents…']);
    expect(items[4]?.submenu).toEqual([{ label: 'in Alpha' }]);
    expect(own.startItemRows).toHaveBeenCalledWith(project, project.tracks?.[0], 'prompt', planItem);
  });

  test('a project with no open track, or no tracks at all, has no track section', () => {
    own.startItemRows.mockReturnValue([]);
    showStartItemMenu(partly<ShellProject>({ id: 'p2', tracks: [partly<ShellTrack>({ id: 't2', name: 'Beta', status: 'done' })] }), { kind: 'todos', itemText: 'Call', prompt: 'p' }, anchor);
    showStartItemMenu(partly<ShellProject>({ id: 'p3' }), { kind: 'todos', itemText: 'Call', prompt: 'p' }, anchor);
    for (const [items] of call.showContextMenu.mock.calls) {
      expect(items.map((item) => item.head ?? item.label ?? '-')).toEqual(['Start a session on this', '-', 'Hand over tonight…', '-', 'Try with two agents…']);
    }
  });
});

describe('Build with the factory', () => {
  /** A Start button in a row, with the mark of the factory beside it when `key` is given. */
  function rowWith(key?: string): HTMLElement {
    const row = document.createElement('div');
    if (key) {
      const mark = document.createElement('button');
      mark.setAttribute('data-factory-key', key);
      row.append(mark);
    }
    const start = document.createElement('button');
    row.append(start);
    return start;
  }
  const itemsOf = (): MenuItem[] => must(call.showContextMenu.mock.calls[0])[0];

  test('is the first row when the item of the row has a mark, and enqueues the item', async () => {
    own.startItemRows.mockReturnValue([]);
    factory.actOnFactory.mockClear();
    showStartItemMenu(project, { kind: 'plan', itemText: 'Build', prompt: 'prompt' }, rowWith('plan:i1'));
    const items = itemsOf();
    expect(items.map((item) => item.head ?? item.label ?? (item.sep ? '-' : ''))).toEqual(['Build with the factory', '-', 'Start a session on this', '-', 'In a track', 'Alpha', 'Gamma', '-', 'Hand over tonight…', '-', 'Try with two agents…']);
    await items[0]?.onClick?.();
    expect(factory.actOnFactory).toHaveBeenCalledWith('p1', { op: 'enqueue', keys: ['plan:i1'] });
  });

  test('is there for a Start button that carries the key itself (an issue of the Issues view), as work item issue:<number>', async () => {
    own.startItemRows.mockReturnValue([]);
    factory.actOnFactory.mockClear();
    const start = rowWith();
    start.setAttribute('data-factory-key', 'issue:7');
    showStartItemMenu(project, { kind: 'issues', itemText: 'owner/repo#7', prompt: 'prompt' }, start);
    const items = itemsOf();
    expect(items[0]?.label).toBe('Build with the factory');
    await items[0]?.onClick?.();
    expect(factory.actOnFactory).toHaveBeenCalledWith('p1', { op: 'enqueue', keys: ['issue:7'] });
  });

  test('is never there for what the factory cannot take: an issue or a merge request of GitLab, even beside a mark', () => {
    own.startItemRows.mockReturnValue([]);
    for (const kind of ['gitlab-issues', 'gitlab-mrs']) {
      call.showContextMenu.mockClear();
      const start = rowWith('issue:7');
      start.setAttribute('data-factory-key', 'issue:7');
      showStartItemMenu(project, { kind: kind, itemText: 'group/project#7', prompt: 'prompt' }, start);
      expect(itemsOf().map((item) => item.label ?? item.head)).not.toContain('Build with the factory');
    }
  });

  test('is not there when the row has no mark (the factory is off, a job works on the item), or the anchor has no parent', () => {
    own.startItemRows.mockReturnValue([]);
    showStartItemMenu(partly<ShellProject>({ id: 'p3' }), { kind: 'todos', itemText: 'Call', prompt: 'p' }, rowWith());
    showStartItemMenu(partly<ShellProject>({ id: 'p3' }), { kind: 'todos', itemText: 'Call', prompt: 'p' }, document.createElement('button'));
    for (const [items] of call.showContextMenu.mock.calls) {
      expect(items.map((item) => item.head ?? item.label ?? '-')).toEqual(['Start a session on this', '-', 'Hand over tonight…', '-', 'Try with two agents…']);
    }
  });
});

describe('the agents of the Start menu', () => {
  const anchor = document.createElement('button');
  const agentRow = (id: string) => partly<AgentProfileRow>({ id, name: `Agent ${id}`, icon: 'sparkle', color: 'blue', status: 'active', approved: true });
  const shown = () => must(call.showContextMenu.mock.calls.at(-1))[0];
  const item = { kind: 'plan', itemText: 'Build', prompt: 'prompt' };
  const openFor = async (id: string) => {
    call.showContextMenu.mockClear();
    showStartItemMenu(partly<ShellProject>({ id }), item, anchor);
    await vi.waitFor(() => expect(call.showContextMenu).toHaveBeenCalled());
  };

  beforeEach(() => {
    own.startItemRows.mockReturnValue([]);
    agentsData.set({ ...agentsData.get(), rows: [agentRow('a1'), agentRow('a2')] });
  });

  test("the project's default agent comes first and starts at once, and every agent is under Start with", async () => {
    const target = { projectPath: '/demo' };
    more.launchTargetFor.mockReturnValue(target);
    Object.assign(window, { api: { getAgentDefaults: () => Promise.resolve({ project: 'a2', tracks: {} }) } });
    await openFor('with-default');
    expect(shown().map((row) => row.label ?? row.head ?? '-')).toContain('Agent a2 (default agent)');
    shown()
      .find((row) => row.label === 'Agent a2 (default agent)')
      ?.onClick?.();
    expect(agentic.startOrTell).toHaveBeenCalledWith(expect.objectContaining({ id: 'a2' }), target, { initialPrompt: 'prompt', planItem: { file: 'plan', itemText: 'Build' } });
    const all: MenuItem[] = (shown().find((row) => row.label === 'Start with…')?.submenu ?? []) as MenuItem[];
    expect(all.map((row) => row.label)).toEqual(['Agent a2', 'Agent a1']);
    (all[1] as { onClick: () => void }).onClick();
    expect(agentic.startOrTell).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'a1' }), target, expect.anything());
  });

  test('without a default only the list is there; the item can be handed over or tried with two agents', async () => {
    Object.assign(window, { api: { getAgentDefaults: () => Promise.resolve({ project: null, tracks: {} }) } });
    await openFor('no-default');
    expect(shown().some((row) => row.label?.includes('(default agent)'))).toBe(false);
    shown()
      .find((row) => row.label === 'Hand over tonight…')
      ?.onClick?.();
    expect(agentic.openHandOver).toHaveBeenCalledWith({ projectId: 'no-default', itemText: 'Build' });
    shown()
      .find((row) => row.label === 'Try with two agents…')
      ?.onClick?.();
    expect(agentic.openDuelStart).toHaveBeenCalledWith('no-default', 'Build', 'prompt', expect.any(Function));
    const [, , , done] = must(agentic.openDuelStart.mock.calls[0]) as [unknown, unknown, unknown, () => void];
    expect(done).not.toThrow();
  });
});
