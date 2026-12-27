// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The header over a task's log: which task it follows and how it says the task is.
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../app/shell/core', () => ({ setActiveSession: vi.fn() }));
vi.mock('../../app/shell/sidebar-controls', () => ({ refreshSidebar: vi.fn() }));
vi.mock('../plans/controller', () => ({ hideViewerPanels: vi.fn() }));
vi.mock('../project-page/routing', () => ({ onTaskLogShown: vi.fn() }));
vi.mock('../projects/list-rows', () => ({ updateProjectTaskIndicators: vi.fn() }));
vi.mock('../projects/helpers-island', () => ({ projectHelpers: () => ({}) }));
vi.mock('../../terminal/terminal-manager', () => ({ platformIsMac: () => true }));

import { taskRunnerPageVariables, updateTaskHeader } from './task-runner';

/** The value, or a failure that says it is missing. */
function got<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error('missing value');
  return value;
}

const SKELETON = `<span id="terminal-header-status"></span><button id="terminal-stop-btn"></button><button id="terminal-restart-task-btn"></button>`;
const text = (id: string): string => document.getElementById(id)?.textContent ?? '';
const run = (extra = {}) => ({ projectPath: '/p', label: 'dev', state: 'running', running: true, output: '', ...extra });

beforeEach(() => {
  taskRunnerPageVariables.activeTaskView.set(null);
  document.body.replaceChildren(...new DOMParser().parseFromString(SKELETON, 'text/html').body.children);
});

describe('updateTaskHeader', () => {
  it('does nothing without a log on screen, a run, or for the run of another task', () => {
    updateTaskHeader(run());
    taskRunnerPageVariables.activeTaskView.set({ projectPath: '/p', label: 'dev' });
    updateTaskHeader(null);
    updateTaskHeader(run({ projectPath: '/q' }));
    updateTaskHeader(run({ label: 'other' }));
    expect(text('terminal-header-status')).toBe('');
  });

  it('says how the task is: running, failed, stopped, or ready', () => {
    taskRunnerPageVariables.activeTaskView.set({ projectPath: '/p', label: 'dev' });
    const stop = got(document.getElementById('terminal-stop-btn'));
    updateTaskHeader(run());
    expect([text('terminal-header-status'), got(document.getElementById('terminal-header-status')).className, stop.style.display]).toEqual(['Running', 'running', '']);
    updateTaskHeader(run({ state: 'failed', running: false, exitCode: 2 }));
    expect([text('terminal-header-status'), got(document.getElementById('terminal-header-status')).className, stop.style.display]).toEqual(['Failed (2)', 'failed', 'none']);
    updateTaskHeader(run({ state: 'stopped', running: false }));
    expect([text('terminal-header-status'), got(document.getElementById('terminal-header-status')).className]).toEqual(['Stopped', 'stopped']);
    updateTaskHeader(run({ state: 'idle', running: false }));
    expect(text('terminal-header-status')).toBe('Ready');
  });

  it('works on a page without the restart button', () => {
    got(document.getElementById('terminal-restart-task-btn')).remove();
    taskRunnerPageVariables.activeTaskView.set({ projectPath: '/p', label: 'dev' });
    expect(() => updateTaskHeader(run())).not.toThrow();
  });
});
