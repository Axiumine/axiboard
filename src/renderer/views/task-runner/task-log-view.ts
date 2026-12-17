// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The terminals of the task logs (the log view of task-runner.ts): one xterm per task, made when its log is first shown
// (createTaskLogView, in task-runner.ts) and taken down here when the log is left or replaced. The terminal is the task's
// own, not a session's, but it draws with the same WebGL budget as the sessions' (terminal-gpu.ts): a context of its own,
// outside the budget, was held for the life of the window by every log opened, and the browser evicts the oldest at about
// 16 of them. What main keeps of the output (256 KB) is what a log shows again when it is opened again.
import type { Terminal } from '@xterm/xterm';
import type { FitAddon } from '@xterm/addon-fit';
import { pageGpu } from '../../terminal/terminal-gpu';

/** One task's log terminal. */
export interface TaskLogEntry {
  key: string;
  projectPath: string;
  label: string;
  terminal: Terminal;
  fitAddon: FitAddon;
  element: HTMLElement;
  loading: boolean;
  outputMirror: string;
  queued: string[];
}

/** As much of a task's output as main keeps (task-manager.ts), which the log is compared with when it is shown again. */
const MIRROR_LIMIT = 256 * 1024;

export const taskLogViews = new Map<string, TaskLogEntry>();

export function taskViewKey(projectPath: string, label: string): string {
  return `${projectPath}\0${label}`;
}

/** The id a log terminal has in the WebGL budget: apart from every session's. */
export const gpuId = (key: string): string => `task:${key}`;

/** Keeps the entry of a log's terminal while the log can be shown. */
export function keepTaskLog(entry: TaskLogEntry): void {
  taskLogViews.set(entry.key, entry);
}

export function fitTaskLog(entry: TaskLogEntry): void {
  requestAnimationFrame(() => {
    try {
      const dimensions = entry.fitAddon.proposeDimensions();
      if (dimensions && dimensions.rows > 1) entry.terminal.resize(dimensions.cols, dimensions.rows);
      else entry.fitAddon.fit();
      entry.terminal.scrollToBottom();
    } catch {
      // Not on screen, or not laid out yet: it is fitted when it is shown.
    }
  });
}

/** Writes what a task printed to its log, and keeps the last of it (as much as main keeps) to compare with when the log is shown again. */
export function writeTaskOutput(entry: TaskLogEntry, data: string): void {
  entry.outputMirror = (entry.outputMirror + data).slice(-MIRROR_LIMIT);
  entry.terminal.write(data);
}

/**
 * Takes a log's terminal down: its WebGL context goes back to the budget, its xterm is disposed (with its zoom and the
 * rest of its add-ons) and its element leaves the page. Nothing is lost: main keeps the output, and showing the log again
 * makes a terminal and writes it from there.
 */
export function disposeTaskLog(key: string): void {
  const entry = taskLogViews.get(key);
  if (!entry) return;
  taskLogViews.delete(key);
  pageGpu()?.unregister(gpuId(key), entry.terminal);
  entry.terminal.dispose();
  entry.element.remove();
}
