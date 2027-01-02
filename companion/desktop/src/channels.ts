// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The names of the messages between the preload and the main process.

export const CHANNEL = {
  info: 'shell:info',
  vault: 'shell:vault',
  socketOpen: 'shell:socket-open',
  socketSend: 'shell:socket-send',
  socketClose: 'shell:socket-close',
  socketEvent: 'shell:socket-event',
  filesSync: 'shell:files-sync',
  files: 'shell:files',
  servePage: 'shell:serve-page',
  notify: 'shell:notify',
  dismiss: 'shell:dismiss',
  shown: 'shell:shown',
  keepRunning: 'shell:keep-running',
  ask: 'shell:ask',
  openExternal: 'shell:open-external',
  microphoneSettings: 'shell:microphone-settings',
  windowOpen: 'shell:window-open',
  windowTitle: 'shell:window-title',
  windowInMain: 'shell:window-in-main',
  windowOnTop: 'shell:window-on-top',
  windowsClose: 'shell:windows-close',
  windowAnswer: 'shell:window-answer',
  pointer: 'shell:pointer',
  pageGoes: 'shell:page-goes',
  focus: 'shell:focus',
  command: 'shell:command',
  ready: 'shell:ready',
} as const;

/** What the preload asks once, as it starts. */
export type ShellInfo = { platform: 'darwin' | 'win32' | 'linux'; version: string; deviceName: string; secure: boolean; focused: boolean };

/** The answer of a synchronous call: an error cannot cross by itself. */
export type SyncAnswer = { value: unknown } | { error: string };
