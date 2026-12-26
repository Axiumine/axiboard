// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The terminals of the task logs (task-log-view.ts): taken down when the log is left (the WebGL context goes back to the page
// budget), and the output a log keeps to compare with what main kept.
import type { Terminal } from '@xterm/xterm';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ gpu: { register: vi.fn(), unregister: vi.fn(), present: true } }));
vi.mock('../../terminal/terminal-gpu', () => ({ pageGpu: () => (h.gpu.present ? h.gpu : undefined) }));

import { disposeTaskLog, gpuId, keepTaskLog, taskLogViews, taskViewKey, writeTaskOutput } from './task-log-view';
import type { TaskLogEntry } from './task-log-view';
import { partly } from '../../../../testing/stand-in';

/** A log entry with a terminal that records what is done to it. */
function entryFor(label: string): TaskLogEntry {
  const key = taskViewKey('/p', label);
  const element = document.createElement('div');
  document.body.append(element);
  const terminal = partly<Terminal>({ dispose: vi.fn(), write: vi.fn() });
  const entry = partly<TaskLogEntry>({ key, projectPath: '/p', label, terminal, element, loading: false, outputMirror: '', queued: [] });
  keepTaskLog(entry);
  return entry;
}

beforeEach(() => {
  vi.clearAllMocks();
  h.gpu.present = true;
  taskLogViews.clear();
  document.body.innerHTML = '';
});

describe('disposeTaskLog', () => {
  it('gives the context back to the budget, disposes the terminal and takes its element and its entry away; an unknown log is nothing', () => {
    const entry = entryFor('dev');
    disposeTaskLog(entry.key);
    expect(h.gpu.unregister).toHaveBeenCalledWith(gpuId(entry.key), entry.terminal);
    expect(gpuId(entry.key)).toBe(`task:${entry.key}`);
    expect(entry.terminal.dispose).toHaveBeenCalledTimes(1);
    expect(entry.element.isConnected).toBe(false);
    expect(taskLogViews.has(entry.key)).toBe(false);
    disposeTaskLog(entry.key);
    expect(entry.terminal.dispose).toHaveBeenCalledTimes(1);
  });

  it('a page without a budget takes it down all the same', () => {
    h.gpu.present = false;
    const entry = entryFor('plain');
    disposeTaskLog(entry.key);
    expect(h.gpu.unregister).not.toHaveBeenCalled();
    expect(entry.terminal.dispose).toHaveBeenCalledTimes(1);
  });
});

describe('writeTaskOutput', () => {
  it('writes the output and keeps of it no more than main keeps, the last of it', () => {
    const entry = entryFor('dev');
    writeTaskOutput(entry, `head${'a'.repeat(200 * 1024)}`);
    writeTaskOutput(entry, `${'b'.repeat(100 * 1024)}tail`);
    expect(entry.outputMirror).toHaveLength(256 * 1024);
    expect(entry.outputMirror.endsWith('btail')).toBe(true);
    expect(entry.outputMirror.startsWith('head')).toBe(false);
    expect(entry.terminal.write).toHaveBeenCalledTimes(2);
  });
});
