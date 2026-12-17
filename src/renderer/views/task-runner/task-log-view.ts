// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The terminal of a task's log (the log view of task-runner.ts): one xterm per task, made when its log is first shown and
// taken down when the log is left or its task is gone. The terminal is the task's own, not a session's, but it draws
// with the same WebGL budget as the sessions' (terminal-gpu.ts): a context of its own, outside the budget, was
// held for the life of the window by every log opened, and the browser evicts the oldest at about 16 of them. What
// main keeps of the output (256 KB) is what a log shows again when it is opened again.
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { UnicodeGraphemesAddon } from '@xterm/addon-unicode-graphemes';
import { WebLinksAddon } from '@xterm/addon-web-links';
import { el } from '../../app/shell/state';
import { platformIsMac } from '../../terminal/platform';
import { pageGpu } from '../../terminal/terminal-gpu';
import { terminalContrast, terminalTheme } from '../../terminal/terminal-themes';
import { createTerminalZoomAddon, terminalFontSize, terminalInitialRows } from '../../terminal/terminal-zoom';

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
const gpuId = (key: string): string => `task:${key}`;

export function createTaskLogView(projectPath: string, label: string): TaskLogEntry {
  const key = taskViewKey(projectPath, label);
  const existing = taskLogViews.get(key);
  if (existing) return existing;

  const container = document.createElement('div');
  container.className = 'terminal-container task-log-container';
  el('terminalsEl').appendChild(container);
  const terminal = new Terminal({
    fontSize: terminalFontSize(),
    rows: terminalInitialRows(),
    fontFamily: "'SF Mono', 'Fira Code', 'Cascadia Code', Menlo, monospace",
    theme: terminalTheme(),
    minimumContrastRatio: terminalContrast(),
    cursorBlink: false,
    scrollback: 10000,
    convertEol: true,
    allowProposedApi: true,
    macOptionClickForcesSelection: true,
  });
  const fitAddon = new FitAddon();
  terminal.loadAddon(fitAddon);
  terminal.loadAddon(new WebLinksAddon((_event, url) => { void window.api.openExternal(url); }));
  terminal.loadAddon(new UnicodeGraphemesAddon());
  terminal.unicode.activeVersion = '15';
  terminal.open(container);
  container.style.backgroundColor = terminalTheme().background as string;
  // WebGL only while the log is on screen and within the page's budget (after terminal.open(): it needs the attached DOM).
  pageGpu()?.register(gpuId(key), terminal, container);

  terminal.onData(data => window.api.sendTaskInput(projectPath, label, data));
  terminal.onResize(({ cols, rows }) => window.api.resizeTask(projectPath, label, cols, rows));
  const isMac = platformIsMac(); // what the page global isMac was
  const entry: TaskLogEntry = {
    key, projectPath, label, terminal, fitAddon, element: container,
    loading: false, outputMirror: '', queued: [],
  };
  taskLogViews.set(key, entry);
  terminal.loadAddon(createTerminalZoomAddon(entry, { mac: isMac }));
  return entry;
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
