// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What an editor's status line says of its language server, the same on the desktop and in the terminal. No DOM, no Node.

interface ServerStatus {
  label?: string | null | undefined;
  state?: string | null | undefined;
  message?: string | null | undefined;
  install?: string | null | undefined;
}

const SUFFIXES: Readonly<Record<string, string>> = {
  starting: ' …',
  indexing: ' …',
  error: ' ⚠',
  'not-installed': ' (not installed)',
  off: ' (off)',
  'too-many': ' (paused)',
  stopped: ' (stopped)',
};

/** The language server's label in the bar: its first language, and its state. */
function lspLabel(status: ServerStatus | null | undefined): string {
  if (!status) return '';
  const label = status.label || 'Language server';
  const name = String(label.split(/,| and /)[0]).trim();
  return `{ } ${name}${SUFFIXES[String(status.state)] ?? ''}`;
}

/** What its state means, in words. */
function lspTitle(status: ServerStatus | null | undefined): string {
  if (!status) return '';
  const words: Readonly<Record<string, string>> = {
    ready: 'running',
    restarted: 'running',
    starting: 'starting',
    indexing: status.message || 'indexing',
    error: status.message || 'stopped with an error',
    'not-installed': `not installed: ${status.install || ''}`,
    off: 'off for this project (its Settings tab)',
    'too-many': 'not started: too many language servers are running',
    elsewhere: 'serving another editor of this file',
    stopped: status.message || 'stopped',
  };
  return `${status.label}: ${words[String(status.state)] || status.state}`;
}

export { lspLabel, lspTitle };
