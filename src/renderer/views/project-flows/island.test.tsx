// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The project flows' island: one flows object for the page, over an environment the page gives (read when a flow runs, not
// when the flows are made), and the errors of using them before they are installed.
import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { FlowsEnv } from './flows-env';
import { partly } from '../../../../testing/stand-in';

type Island = typeof import('./island');
let island: Island;

// The beforeEach imports the island afresh for each test. The first import also compiles its modules, which takes more
// than the ten seconds a hook has on a loaded computer: they are compiled here, once, when the test file loads. Each
// import after it only runs them again.
await import('./island');

beforeEach(async () => {
  vi.resetModules();
  island = await import('./island');
});

describe('the flows before the page installs them', () => {
  test('projectFlows() says they are not installed', () => {
    expect(() => island.projectFlows()).toThrow('projectFlows is not installed');
  });

  test('a flow that runs before the environment is given says so', async () => {
    // The focus listener the install adds to the window would outlive this test: leave it out.
    const add = vi.spyOn(window, 'addEventListener').mockImplementation(() => undefined);
    try {
      const flows = island.installProjectFlows();
      await expect(flows.promptNewTrack({ id: 'p1', name: 'Alpha' })).rejects.toThrow('the project flows environment is not installed');
    } finally {
      add.mockRestore();
    }
  });
});

describe('the flows after it', () => {
  test('installProjectFlows makes the page one and repaints the list on a window focus when a project is snoozed', () => {
    const renderProjectList = vi.fn();
    const env = partly<FlowsEnv>({
      currentProjectTree: () => ({ projects: [{ id: 'p1', name: 'Alpha', snoozedUntil: '2099-01-01T00:00:00.000Z' }] }),
      renderProjectList,
    });
    island.setPageFlowsEnv(env);
    const flows = island.installProjectFlows();
    expect(island.projectFlows()).toBe(flows);
    window.dispatchEvent(new Event('focus'));
    expect(renderProjectList).toHaveBeenCalledTimes(1);
  });

  test('the flows read the environment when they run: the one given last', async () => {
    const showPromptDialog = vi.fn().mockResolvedValue(null);
    island.setPageFlowsEnv(partly<FlowsEnv>({ showPromptDialog }));
    const flows = island.installProjectFlows();
    await flows.promptNewTrack({ id: 'p1', name: 'Alpha' });
    expect(showPromptDialog).toHaveBeenCalledTimes(1);
    const second = vi.fn().mockResolvedValue(null);
    island.setPageFlowsEnv(partly<FlowsEnv>({ showPromptDialog: second }));
    await flows.promptNewTrack({ id: 'p1', name: 'Alpha' });
    expect(second).toHaveBeenCalledTimes(1);
    expect(showPromptDialog).toHaveBeenCalledTimes(1);
  });
});
