// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A link of a document: the computer says what file or folder it names, read from the document's folder, and it opens
// here. One inside the project's folder opens as a file of the project.
import type { Link } from '../../../link/link';
import type { ViewTarget } from '../../../ui/contract';
import { isRecord } from '../../../ui/record';

interface LinkTarget {
  readonly filePath: string;
  /** Where in it, from 1; '' for none. */
  readonly line: string;
  readonly column: string;
  readonly directory: boolean;
}

const numberText = (value: unknown): string => (typeof value === 'number' ? String(value) : '');

export async function resolveLink(link: Link, href: string, from: string): Promise<LinkTarget | null> {
  const answer = await link.computer('resolve-document-link', href, from);
  const { filePath, line, column, directory } = isRecord(answer) ? answer : {};
  if (typeof filePath !== 'string') return null;
  return { filePath, line: numberText(line), column: numberText(column), directory: directory === true };
}

interface Place {
  readonly viewId: string;
  readonly target: ViewTarget;
}

/** Where a link leads; null for a folder outside the project, which has no view. */
export function placeOf(found: LinkTarget, { projectId, folder }: ViewTarget, anchor: string): Place | null {
  const { filePath, line, column } = found;
  const inside = projectId && folder && filePath.startsWith(`${folder}/`) ? filePath.slice(folder.length + 1) : '';
  const at: Record<string, string> = { ...(line ? { line, column } : {}), ...(anchor ? { anchor } : {}) };
  if (found.directory) return inside ? { viewId: 'files.tree', target: { projectId: String(projectId), folder: String(folder), focusOn: { path: inside } } } : null;
  if (!inside) return { viewId: 'files.listed-editor', target: { focusOn: { filePath, panel: '1', ...at } } };
  return { viewId: 'files.editor', target: { projectId: String(projectId), folder: String(folder), focusOn: { path: inside, ...at } } };
}
