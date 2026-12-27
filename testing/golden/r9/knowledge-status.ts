// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Knowledge tab's demo project and CBM's status of it (knowledge.fixtures.ts).

export const NOW = Date.UTC(2026, 0, 1, 15, 30);

export const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();

export const ROOT = '/work/demo';

export const APP = '/work/demo-app';

export const API = '/work/demo-api';

export const WORKTREE = '/work/demo-app.worktrees/feature-cart';

export type ProjectVariant = 'full' | 'single' | 'bare' | 'empty';

/** The project row the page gives the tab. */
export function projectOf(variant: ProjectVariant): Record<string, unknown> {
  const id = 'p1';
  if (variant === 'single') return { id, root: ROOT, folders: [{ path: APP, mode: 'in-place' }] };
  if (variant === 'bare') return { id, root: ROOT, folders: [] };
  if (variant === 'empty') return { id, folders: [] };
  return {
    id,
    root: ROOT,
    folders: [
      { path: APP, mode: 'in-place' },
      { path: API, mode: 'in-place' },
      { path: WORKTREE, mode: 'worktree', sourcePath: APP, branch: 'feature/cart' },
    ],
  };
}

// --- CBM's status (getKnowledgeStatus) ---

export const BINARY = {
  found: { path: '/opt/cbm/codebase-memory-mcp', version: '0.12.1', source: 'agents', ok: true },
  minimum: '0.12.1',
  pinned: '0.12.1',
  latest: '0.12.1',
  updateAvailable: false,
  canDownload: true,
  installDir: '/home/demo/.local/bin',
  releasePage: 'https://example.test/cbm/releases',
  download: null,
};

export const SETTINGS = { enabled: true, autoRefresh: true, mode: 'full', crossRepo: true, toolProfile: 'all', savedQueries: [] as unknown[] };

const AGENTS = { claude: 'global', codex: 'session', opencode: 'session' };

export type Json = Record<string, unknown>;

/** A folder and a whole status, as CBM's answers list them. */
type Folder = Json & { index?: Json | null };

type Status = Json & { folders: Folder[]; settings: Json };

export function folderStatus(path: string, fields: Folder = {}): Folder {
  return { path, name: null, indexed: false, index: null, job: null, shared: false, inner: [], ...fields };
}

export function indexedFolder(path: string, [name, nodes, minutes]: [string, number, number], fields: Folder = {}): Folder {
  return folderStatus(path, {
    name,
    indexed: true,
    index: {
      status: 'ready',
      nodes,
      edges: nodes * 3,
      indexed_at: ago(minutes),
      root_path: path,
      cross_repo: { status: 'never_run' },
    },
    ...fields,
  });
}

/** The status of the full project: the project folder, two repositories and a worktree, all indexed. */
export function fullStatus(): Status {
  return {
    binary: { ...BINARY },
    client: { running: true },
    settings: { ...SETTINGS },
    agents: { ...AGENTS },
    folders: [
      indexedFolder(ROOT, ['work-demo', 300, 90], { mode: 'project' }),
      indexedFolder(APP, ['work-demo-app', 1200, 5], {
        mode: 'in-place',
        index: {
          status: 'ready',
          nodes: 1200,
          edges: 3600,
          indexed_at: ago(5),
          root_path: APP,
          cross_repo: { status: 'ran', targets: ['demo-api'], total_cross_edges: 12 },
          parse_partial: { count: 2 },
          parse_unusable: { count: 1 },
          skipped: { count: 1 },
          not_indexed: { files_count: 3, dirs_count: 3 },
        },
        inner: [{ name: 'work-demo-app-src', rel: 'src' }],
      }),
      indexedFolder(API, ['demo-api', 800, 65], { mode: 'in-place', shared: true }),
      indexedFolder(WORKTREE, ['work-demo-app-feature', 1180, 20], { mode: 'worktree', sourcePath: APP, branch: 'feature/cart' }),
    ],
  };
}

/** Like fullStatus, with the folders `edit` rewrites (by path). */
export function withFolder(status: Status, path: string, edit: (folder: Folder) => Folder): Status {
  return { ...status, folders: status.folders.map((f) => (f.path === path ? edit(f) : f)) };
}

/** The status of a project that has one repository, not indexed yet. */
export function freshStatus(variant: 'single' | 'bare' = 'single'): Status {
  const folders = variant === 'bare' ? [folderStatus(ROOT, { mode: 'project' })] : [folderStatus(ROOT, { mode: 'project' }), folderStatus(APP, { name: 'work-demo-app', mode: 'in-place' })];
  return { binary: { ...BINARY }, client: { running: false }, settings: { ...SETTINGS, mode: 'moderate' }, agents: { ...AGENTS }, folders };
}

export function noBinaryStatus(fields: Json = {}): Json {
  return { binary: { ...BINARY, found: null, download: null, ...fields }, client: {}, settings: { ...SETTINGS }, agents: {}, folders: [] };
}
