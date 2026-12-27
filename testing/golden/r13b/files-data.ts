// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Files tab's demo data (files.fixtures.ts): the files, the agents and the fake main process.

// --- demo data ---

export const T = Date.UTC(2025, 11, 30, 10, 0, 0);

export const file = (filePath: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  filePath,
  filename: filePath.split('/').pop(),
  displayPath: filePath.split('/').slice(0, -1).join('/') + '/',
  modified: T,
  exists: true,
  ...extra,
});

const AGENTS = {
  global: { files: [file('/home/demo/.claude/CLAUDE.md', { displayPath: '~/.claude' })] },
  projects: [
    { folder: '-work-demo-shop', projectPath: '/work/demo/shop', shortName: 'demo/shop', files: [file('/work/demo/shop/CLAUDE.md'), file('/work/demo/shop/AGENTS.md'), file('/work/demo/shop/schedule-nightly.md')] },
    { folder: '-work-demo-api', projectPath: '/work/demo/api', shortName: 'demo/api', files: [file('/work/demo/api/CLAUDE.md')] },
  ],
};

interface OpenedState {
  opened: Record<string, unknown>[];
  pinned: Record<string, unknown>[];
  pinnedProjects: string[];
}

const initialOpened = (): OpenedState => ({
  opened: [file('/work/demo/notes/todo.txt'), file('/work/demo/shop/CLAUDE.md'), file('/work/demo/blog/post.md'), file('/tmp/demo/gone.md', { exists: false })],
  pinned: [file('/work/demo/blog/post.md'), file('/work/demo/notes/todo.txt')],
  pinnedProjects: ['-work-demo-shop'],
});

/** A fake main process: the lists, changed by the calls the tab makes. */
export function filesApi(extra: Record<string, unknown> = {}, state: OpenedState = initialOpened()): Record<string, unknown> {
  const snapshot = (): OpenedState => JSON.parse(JSON.stringify(state)) as OpenedState;
  const move = <T>(list: T[], item: T, to: number): void => {
    list.splice(list.indexOf(item), 1);
    list.splice(to, 0, item);
  };
  return {
    getMemories: () => Promise.resolve(JSON.parse(JSON.stringify(AGENTS))),
    getOpenedFiles: () => Promise.resolve(snapshot()),
    listDrafts: () => Promise.resolve([]),
    getDraft: () => null,
    readFileForPanel: (filePath: string) => Promise.resolve(filePath.includes('gone') || filePath.includes('binary') ? { ok: false, error: 'Not found' } : { ok: true, content: `# ${filePath}\n`, mtime: 1 }),
    setFilePinned: (filePath: string, pinned: boolean) => {
      state.pinned = state.pinned.filter((f) => f.filePath !== filePath);
      if (pinned) state.pinned.push(state.opened.find((f) => f.filePath === filePath) || file(filePath));
      return Promise.resolve(snapshot());
    },
    movePinnedFile: (filePath: string, to: number) => {
      const item = state.pinned.find((f) => f.filePath === filePath);
      if (item) move(state.pinned, item, to);
      return Promise.resolve(snapshot());
    },
    setFilesProjectPinned: (key: string, pinned: boolean) => {
      state.pinnedProjects = state.pinnedProjects.filter((k) => k !== key);
      if (pinned) state.pinnedProjects.push(key);
      return Promise.resolve(snapshot());
    },
    movePinnedFilesProject: (key: string, to: number) => {
      move(state.pinnedProjects, key, to);
      return Promise.resolve(snapshot());
    },
    removeOpenedFile: (filePath: string) => {
      state.opened = state.opened.filter((f) => f.filePath !== filePath);
      state.pinned = state.pinned.filter((f) => f.filePath !== filePath);
      return Promise.resolve(snapshot());
    },
    openFileWindow: () => Promise.resolve(true),
    saveMemory: () => Promise.resolve({ ok: true }),
    saveFileForPanel: () => Promise.resolve({ ok: true }),
    revealFile: () => Promise.resolve(),
    ...extra,
  };
}

export const row = (filePath: string): string => `.memory-item[data-filepath="${filePath}"]`;

export const LIST = '#memory-content';

export const SELECT = '#files-filter-select';

export const todo = '/work/demo/notes/todo.txt';

export const post = '/work/demo/blog/post.md';

export const shopClaude = '/work/demo/shop/CLAUDE.md';

export const shopAgents = '/work/demo/shop/AGENTS.md';

export const apiClaude = '/work/demo/api/CLAUDE.md';
