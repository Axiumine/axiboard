// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A file with no name yet: its text is in no file until it is saved into a folder of a project. Until then it is kept on
// this device alone (drafts/device-copy), and the Files page finds it again.
import type { Href } from 'expo-router';

import type { Project } from '@/projects/model';

import { baseName } from './computer-path';
import { listCopies } from './drafts/device-copy';
import { draftKey } from './drafts/place';
import type { FileSource } from './file-source';
import { filesRoots } from './model';

const PREFIX = 'untitled:';

export const untitledSource = (id: string): FileSource => ({ kind: 'local', uri: PREFIX + id });
export const newUntitledHref = (projectId?: string): Href => untitledHref(Date.now().toString(36), projectId);
export const untitledHref = (id: string, projectId?: string): Href => ({ pathname: '/untitled', params: { id, ...(projectId ? { projectId } : {}) } });

/** The files with no name left with text in them: the first line that says something stands for the name. */
export function untitledLeft(): { id: string; title: string }[] {
  const start = draftKey(untitledSource(''), undefined);
  return listCopies()
    .filter(({ key, content }) => key.startsWith(start) && !!content?.trim())
    .map(({ key, content }) => ({ id: key.slice(start.length), title: content!.trim().split('\n', 1)[0]!.slice(0, 80) }))
    .sort((a, b) => b.id.localeCompare(a.id));
}

/** A folder an untitled file can be saved into: those of the project it was made from first. */
export type SaveFolder = { root: string; label: string };
export function saveFolders(projects: readonly Project[], projectId: string | undefined): SaveFolder[] {
  const inOrder = [...projects.filter(({ id }) => id === projectId), ...projects.filter(({ id }) => id !== projectId)];
  const folders = inOrder.flatMap((project) => filesRoots(project).map(({ path }) => ({ root: path, label: path === project.root ? project.name : `${project.name} · ${baseName(path)}` })));
  return folders.filter(({ root }, i) => folders.findIndex((each) => each.root === root) === i);
}
