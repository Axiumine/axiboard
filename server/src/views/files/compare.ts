// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is kept between two picks of the tree: the file selected to be compared, and the file last in the editor, which
// another one opens beside.
import type { Link } from '../../link/link';
import type { ViewTarget } from '../../ui/contract';
import { refPath, type FileRef } from './document';

export interface Side {
  readonly root: string;
  readonly rel: string;
}

const selected = new WeakMap<Link, Side>();
const shown = new WeakMap<Link, FileRef>();

export function selectForCompare(link: Link, side: Side): void {
  selected.set(link, side);
}

export const comparedFrom = (link: Link): Side | undefined => selected.get(link);

export function noteShown(link: Link, file: FileRef): void {
  shown.set(link, file);
}

/** The two files as the comparison is asked. */
export const compareTarget = (projectId: string, left: Side, right: Side): ViewTarget => ({ projectId, folder: right.root, focusOn: { leftRoot: left.root, leftPath: left.rel, path: right.rel } });

/** What opens a file beside the one last in the editor: alone where there is none other. */
export function sideTarget(link: Link, projectId: string, right: Side): { viewId: string; target: ViewTarget } {
  const left = shown.get(link);
  const target: ViewTarget = { projectId, folder: right.root, focusOn: { path: right.rel } };
  if (!left || refPath(left) === `${right.root}/${right.rel}`) return { viewId: 'files.editor', target };
  // One outside the lists is read as any file of the computer there too.
  const beside: Record<string, string> = 'root' in left ? { leftRoot: left.root, leftPath: left.path } : { leftFile: left.filePath, ...(left.anyPath ? { leftPanel: '1' } : {}) };
  return { viewId: 'files.side', target: { ...target, focusOn: { path: right.rel, ...beside } } };
}
