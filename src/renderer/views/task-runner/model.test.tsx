// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The two pure helpers of the task runner's model: the state column's text and the running count.
import { describe, expect, it } from 'vitest';
import { runningTaskCount, taskStateText } from './model';
import type { ProjectTask, TaskProject } from './model';

describe('taskStateText', () => {
  it('is empty without a run, and for a state it does not know', () => {
    expect(taskStateText(null)).toBe('');
    expect(taskStateText(undefined)).toBe('');
    expect(taskStateText({})).toBe('');
    expect(taskStateText({ state: 'queued' })).toBe('');
  });

  it('says Running, and Stopped', () => {
    expect(taskStateText({ state: 'running' })).toBe('Running');
    expect(taskStateText({ state: 'stopped' })).toBe('Stopped');
  });

  it('says Failed, with the exit code when there is one', () => {
    expect(taskStateText({ state: 'failed' })).toBe('Failed');
    expect(taskStateText({ state: 'failed', exitCode: null })).toBe('Failed');
    expect(taskStateText({ state: 'failed', exitCode: 2 })).toBe('Failed (2)');
    expect(taskStateText({ state: 'failed', exitCode: 0 })).toBe('Failed (0)');
  });

  it('says Finished, or Exited with the exit code', () => {
    expect(taskStateText({ state: 'exited' })).toBe('Finished');
    expect(taskStateText({ state: 'exited', exitCode: null })).toBe('Finished');
    expect(taskStateText({ state: 'exited', exitCode: 0 })).toBe('Exited 0');
    expect(taskStateText({ state: 'exited', exitCode: 130 })).toBe('Exited 130');
  });
});

describe('runningTaskCount', () => {
  const task = (label: string, running?: boolean): ProjectTask => ({ label, run: running === undefined ? null : { running } });

  it('counts the tasks whose run is running', () => {
    const project: TaskProject = { projectPath: '/p', tasks: [task('a', true), task('b', false), task('c'), { label: 'd' }, task('e', true)] };
    expect(runningTaskCount(project)).toBe(2);
  });

  it('is 0 without a project, without tasks, or with the tasks undefined', () => {
    expect(runningTaskCount(null)).toBe(0);
    expect(runningTaskCount(undefined)).toBe(0);
    expect(runningTaskCount({ projectPath: '/p' })).toBe(0);
    expect(runningTaskCount({ projectPath: '/p', tasks: [] })).toBe(0);
  });
});
