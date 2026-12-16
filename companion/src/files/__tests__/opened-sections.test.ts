// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it } from '@jest/globals';
import { buildFilesSections } from '@axiboard/shared/files-sections';

// The phone builds its Files tab with the desktop's own rules (shared/src/files-sections).
const file = (filePath: string, extra: Record<string, unknown> = {}) => ({ filePath, filename: filePath.split('/').pop(), ...extra });
const agents = {
  global: { files: [file('/demo/.claude/CLAUDE.md', { displayPath: '~/.claude' })] },
  projects: [{ folder: '-demo-app', projectPath: '/demo/app', shortName: 'demo/app', files: [file('/demo/app/CLAUDE.md')] }],
};
const opened = { opened: [file('/notes/todo.md')], pinned: [file('/notes/pinned.md')], pinnedProjects: [] };

describe("the phone's Files tab", () => {
  it('keeps a pinned file of no project in the pins at the top', () => {
    const sections = buildFilesSections({ agents, opened, filter: 'all' });
    expect(sections.pinned.map((f) => f.filePath)).toEqual(['/notes/pinned.md']);
    expect(sections.opened.map((f) => f.filePath)).toEqual(['/notes/todo.md']);
  });

  it('hides the Global group when only the opened files are shown', () => {
    const sections = buildFilesSections({ agents, opened, filter: 'opened' });
    expect(sections.groups.some((g) => g.key === '__global__')).toBe(false);
    expect(buildFilesSections({ agents, opened, filter: 'all' }).groups.some((g) => g.key === '__global__')).toBe(true);
  });
});
