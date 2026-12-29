// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { FileEntry, ListedFile, SearchFile } from '@axiboard/shared/remote/dto-files';

import { HOME, ROOTS } from '../sample/projects';
import type { Answers } from '../types';
import type { DemoWorld } from '../world';

// Folders, files and searches over the demo's made-up files. A saved file is kept until the demo is left.

function list(world: DemoWorld, [root, relative]: any[]) {
  const inside = relative ? `${relative}/` : '';
  const entries = new Map<string, FileEntry>();
  for (const [path, content] of Object.entries(world.files[root] ?? {})) {
    if (!path.startsWith(inside)) continue;
    const [name, ...below] = path.slice(inside.length).split('/');
    const folder = below.length > 0;
    entries.set(name, { name, relativePath: `${inside}${name}`, type: folder ? 'directory' : 'file', size: folder ? 0 : content.length, viewable: !folder, previewType: folder ? null : 'text' });
  }
  const order = (a: FileEntry, b: FileEntry) => a.type.localeCompare(b.type) || a.name.localeCompare(b.name);
  return { ok: true, entries: [...entries.values()].sort(order) };
}

function text(content: string | undefined) {
  if (content === undefined) return { ok: false, error: 'No such file in the demo', code: 'ENOENT' };
  return { ok: true, previewType: 'text', content, version: String(content.length) };
}

const at = (world: DemoWorld, path: string): string | undefined => {
  const root = Object.keys(world.files).find((folder) => path.startsWith(`${folder}/`));
  return root ? world.files[root][path.slice(root.length + 1)] : undefined;
};

function search(world: DemoWorld, [root, { query }]: any[]) {
  const wanted = String(query).toLowerCase();
  const files: SearchFile[] = Object.entries(world.files[root] ?? {}).flatMap(([path, content]) => {
    const matches = content.split('\n').flatMap((line, index) => {
      const column = line.toLowerCase().indexOf(wanted);
      return column < 0 ? [] : [{ line: index + 1, column, length: wanted.length, text: line.slice(column, column + wanted.length), before: line.slice(Math.max(0, column - 60), column), after: line.slice(column + wanted.length) }];
    });
    return matches.length ? [{ path, matches }] : [];
  });
  return { ok: true, files, fileCount: files.length, matchCount: files.reduce((sum, f) => sum + f.matches.length, 0), limitHit: false };
}

const OPENED = [`${ROOTS.trail}/src/map/MapView.tsx`, `${ROOTS.trail}/README.md`, `${ROOTS.bakery}/src/order.html`];

function listedFile(world: DemoWorld, filePath: string): ListedFile {
  return { filePath, filename: filePath.split('/').at(-1)!, displayPath: filePath.replace(HOME, '~'), modified: new Date(world.now - 3_600_000).toISOString(), exists: true };
}

/** The note, the memory: made with `content` when the project has none yet. */
function create(world: DemoWorld, [id, name, content]: any[]) {
  const root = world.projects.find((p) => p.id === id)?.root;
  if (root) (world.files[root] ??= {})[name] ??= content ?? '';
  return { ok: !!root };
}

function memories(world: DemoWorld) {
  const file = (filePath: string) => ({ filename: 'CLAUDE.md', filePath, modified: new Date(world.now - 86_400_000).toISOString(), displayPath: filePath.replace(HOME, '~') });
  return { global: { files: [file(`${HOME}/.claude/CLAUDE.md`)] }, projects: [{ folder: 'trail-notes', projectPath: ROOTS.trail, shortName: 'trail-notes', files: [file(`${ROOTS.trail}/CLAUDE.md`)] }] };
}

export const FILES: Answers = {
  'list-project-directory': ({ world }, params) => list(world, params),
  'read-project-file': ({ world }, [root, path]) => text(world.files[root]?.[path]),
  'read-listed-file': ({ world }, [path]) => text(at(world, path)),
  'create-project-file': ({ world }, params) => create(world, params),
  'save-project-file': ({ world }, [root, path, content]) => {
    if (world.files[root]) world.files[root][path] = content;
    return { ok: true, version: String(content.length) };
  },
  'search-project-files': ({ world }, params) => search(world, params),
  'get-opened-files': ({ world }) => ({ opened: OPENED.map((path) => ({ ...listedFile(world, path), openedAt: new Date(world.now - 600_000).toISOString() })), pinned: [listedFile(world, `${ROOTS.trail}/CLAUDE.md`)], pinnedProjects: [] }),
  'get-memories': ({ world }) => memories(world),
  'get-sidebar-counts': () => ({ plans: 2, openedFiles: OPENED }),
};
