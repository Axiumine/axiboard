// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the fourth and sixth parts of the session file panel's coverage tests (file-panel.coverage-d/f.test.tsx) share:
// how they find an element, wait, open the panel of a session and answer the listing of the project's folders.
import * as panel from '../../src/renderer/views/files/file-panel';
import { must } from './cov12-dom';
import { api } from './cov12-file-panel';
import { world } from './cov12-file-panel-page';

export const q = (selector: string): HTMLElement => must(document.querySelector<HTMLElement>(selector));
export const settle = async (): Promise<void> => {
  for (let i = 0; i < 8; i++) await Promise.resolve();
};
export function ready(sessionId = 's1', projectPath = '/p'): void {
  world.sessions.set(sessionId, { projectPath });
  panel.initFilePanel();
  panel.switchPanel(sessionId);
}
export const DIFF = { oldFilePath: '/p/x.ts', oldContent: 'old', newContent: 'new' };
export const DIR = { name: 'src', relativePath: 'src', type: 'directory' };
export const FILE = { name: 'a.ts', relativePath: 'a.ts', type: 'file', viewable: true };
export const listing = (entries: Record<string, unknown[]>) => api.listProjectDirectory.mockImplementation((_root, relativePath) => Promise.resolve({ ok: true, entries: entries[relativePath] ?? [] }));
export const change = { projectPath: '/p', relativePath: 'a.ts', filePath: '/p/a.ts' };
