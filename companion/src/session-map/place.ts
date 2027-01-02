// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where a file of the map is among the projects, and the window of its own of what a card stands for.
import { listedFileHref } from '@/files/open-listed';
import { filesRoots } from '@/files/model';
import type { OpenTab } from '@/files/editors/model';
import type { Project } from '@/projects/model';
import { openWindow } from '@/windows/open';
import { openSessionWindow } from '@/windows/session-windows';
import type { MapNode } from '@axiboard/shared/session-map/types';
import { isFile, isPage } from './open';

/** A file in a folder of a project, in a folder of none, or only listed by the computer. */
export type FilePlace = { file: OpenTab; project: Project | null } | { listed: string };

export async function placeOfFile(path: string, projects: readonly Project[]): Promise<FilePlace> {
  const { params } = (await listedFileHref(path)) as unknown as { params: { root?: string; path?: string } };
  const { root, path: inRoot } = params;
  if (!root || !inRoot) return { listed: path };
  return { file: { root, path: inRoot }, project: projects.find((project) => filesRoots(project).some((folder) => folder.path === root)) ?? null };
}

/** A page is served on the computer: no window here can show it. */
export const hasWindow = (node: MapNode): boolean => node.kind !== 'thing' || !isPage(node);

async function openFileWindow(path: string, projects: readonly Project[]): Promise<void> {
  const place = await placeOfFile(path, projects);
  if ('listed' in place) openWindow({ kind: 'file', params: { listed: place.listed } });
  else if (place.project) openWindow({ kind: 'project', projectId: place.project.id, tab: 'files', file: place.file }, place.project.name);
  else openWindow({ kind: 'file', params: { root: place.file.root, path: place.file.path } });
}

/** The whole project in a window of its own, already on the card's session or file; of a question, on the session that asked. */
export async function openInWindow(node: MapNode, projects: readonly Project[]): Promise<void> {
  if (node.kind === 'thing' && isFile(node)) return openFileWindow(node.thing.place, projects);
  const { id, project } = node.owner;
  if (project.id) openWindow({ kind: 'project', projectId: project.id, tab: 'session', session: id }, project.name);
  else openSessionWindow(id);
}
