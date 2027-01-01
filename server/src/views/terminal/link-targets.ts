// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which files the links of a terminal lead to: the computer resolves them, from the session's folder, its project's
// and the attached ones, as for the desktop's terminal. What leads to no file is no link.
import { projectOf } from '@axiboard/shared/session-places';
import type { FileTarget } from '@axiboard/shared/terminal-links';
import type { Link } from '../../link/link';
import type { LinkHit } from './link-model';

export interface ShownLink {
  readonly hit: LinkHit;
  /** The files it leads to: more than one where a name fits several; none for an address or an interface. */
  readonly files: readonly FileTarget[];
}

export interface LinkContext {
  readonly cwd: string | null;
  readonly projectRoot: string | null;
  readonly folders: readonly string[];
}

/** As many as the computer resolves in one call. */
const AT_ONCE = 32;

/** The folders a session's file names are read from; `folder` is the one its program said it is in. */
export async function contextOf(link: Link, sessionId: string, folder: string | null): Promise<LinkContext> {
  const [listed, tree] = await Promise.all([link.request('get-projects', false), link.request('get-project-tree', false)]);
  const session = listed.flatMap((one) => one.sessions).find((one) => one.sessionId === sessionId);
  const owner = session && projectOf(session, tree.projects);
  const project = tree.projects.find((one) => one.id === owner?.id);
  return { cwd: folder ?? session?.projectPath ?? null, projectRoot: project?.root ?? null, folders: (project?.folders ?? []).map((one) => one.path) };
}

/** The files each reference leads to. */
async function filesOf(link: Link, references: readonly string[], context: LinkContext): Promise<ReadonlyMap<string, FileTarget[]>> {
  const found = new Map<string, FileTarget[]>();
  for (let at = 0; at < references.length; at += AT_ONCE) {
    const asked = references.slice(at, at + AT_ONCE);
    const answer = await link.computer('resolve-terminal-files', asked, { ...context });
    asked.forEach((reference, index) => {
      const target = answer?.[index];
      const choices = target?.choices ?? (target?.filePath ? [target] : []);
      found.set(reference, [...choices]);
    });
  }
  return found;
}

/** The links there are, with their files. */
export async function targetsOf(link: Link, hits: readonly LinkHit[], context: LinkContext): Promise<ShownLink[]> {
  const references = [...new Set(hits.filter((hit) => hit.kind === 'file').map((hit) => hit.uri))];
  const byReference = await filesOf(link, references, context);
  // Only a file's address was asked about.
  return hits.map((hit) => ({ hit, files: byReference.get(hit.uri) ?? [] })).filter((shown) => shown.hit.kind !== 'file' || shown.files.length > 0);
}
