// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Making a project (projects.ts): its folder, its brief, its rows and the folders attached to it.

import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { makeFolder } from './made-folder';
import { present } from '../common/present';
import { isList, messageOf as errMessage } from '../common/unknown-values';
import { state } from './projects-state';
import { BRANCH_NAME_RE, shown } from './projects-fs';
import { projectsRoot, uniqueSlug } from './projects-root';
import { folderChanged, projectCreated } from './projects-events';
import { writeProjectFiles } from './projects-brief';
import { applyTemplate, readTemplate, type Template } from './projects-templates';
import { attachWorktree, normalizeFolderSpec, type NewFolder } from './projects-folders';
import { loadProjectNode } from './projects-nodes';
import { refreshPlanWatchers } from './projects-plan-watch';
import type { ProjectInput } from './projects-types';

interface CreateProjectSpec {
  name?: unknown;
  folders?: unknown;
  branchName?: unknown;
  template?: unknown;
  sharedBranch?: unknown;
}

/** The rows that go with a new project's own: its in-place folders, and the tracks of its template. */
function insertProjectParts(row: ProjectInput, inPlace: Array<{ path: string }>, template: Template | null): void {
  inPlace.forEach((f, i) => state.db.upsertProjectFolder({ projectId: row.id, path: f.path, mode: 'in-place', sortOrder: i }));
  // A template's tracks start in the project folder and inherit the default CLI
  // unless the template names one.
  template?.tracks.forEach((t, i) =>
    state.db.insertTrack({
      id: crypto.randomUUID(),
      projectId: row.id,
      name: t.name,
      cwd: null,
      cli: t.cli && state.isHarnessId(t.cli) ? t.cli : null,
      status: 'active',
      sortOrder: i,
      created: row.created,
    }),
  );
}

/** The folders asked for, each once. */
function requestedFolders(folders: unknown): { folders: NewFolder[]; error?: undefined } | { error: string } {
  const list: NewFolder[] = [];
  for (const raw of isList(folders) ? folders : []) {
    const normalized = normalizeFolderSpec(raw);
    if (normalized.error !== undefined) return { error: normalized.error };
    if (list.some((f) => f.path === normalized.path)) continue;
    list.push(normalized);
  }
  return { folders: list };
}

interface Asked {
  name: string;
  folders: NewFolder[];
  branchName: string | null;
  template: Template | null;
  sharedBranch: boolean;
}

/** The one branch name its worktrees share, when one is asked for. */
function askedBranch(value: unknown): { branchName: string | null; error?: undefined } | { error: string } {
  const branchName = typeof value === 'string' && value.trim() ? value.trim() : null;
  if (branchName && !BRANCH_NAME_RE.test(branchName)) return { error: `Invalid branch name: ${branchName}` };
  return { branchName };
}

function askedTemplate(kind: unknown): { template: Template | null; error?: undefined } | { error: string } {
  if (!kind) return { template: null };
  const template = readTemplate(kind);
  if (!template) return { error: `Unknown template: ${shown(kind)}` };
  return { template };
}

/** What a new project is asked to be, or why it cannot be made. */
function askedProject(spec: CreateProjectSpec | null | undefined): Asked | { error: string } {
  const name = typeof spec?.name === 'string' ? spec.name.trim() : '';
  if (!spec || !name) return { error: 'Project name is required' };

  const requested = requestedFolders(spec.folders);
  if (requested.error !== undefined) return { error: requested.error };
  const branch = askedBranch(spec.branchName);
  if (branch.error !== undefined) return { error: branch.error };
  const template = askedTemplate(spec.template);
  if (template.error !== undefined) return { error: template.error };
  const sharedBranch = spec.sharedBranch === undefined ? true : !!spec.sharedBranch;
  return { name, folders: requested.folders, branchName: branch.branchName, template: template.template, sharedBranch };
}

/** The folder and its row are made together: when a write or the row fails, the folder this call made is removed. */
function makeProject(row: ProjectInput, inPlace: Array<{ path: string }>, template: Template | null): { error: string } | null {
  const { root, name, slug } = row;
  try {
    makeFolder(
      root,
      () => {
        const header = template ? applyTemplate(template, root, { name, slug, root }) : null;
        writeProjectFiles(
          root,
          name,
          inPlace.map((f) => f.path),
          header,
        );
        state.db.insertProject(row);
      },
      (err) => state.log.error?.(`[projects] could not remove ${root} after a failure`, err),
    );
  } catch (err) {
    return { error: `Could not create ${root}: ${errMessage(err)}` };
  }
  return null;
}

/** A checkout of each repository asked for as a worktree; what could not be attached, and what a hook spoiled. */
async function attachWorktrees(projectId: string, worktrees: NewFolder[]): Promise<{ errors: string[]; warnings: string[] }> {
  const errors: string[] = [];
  const warnings: string[] = [];
  // Two repositories of the same name (nested ones, often) get a folder each.
  const dirNames = state.uniqueNames(worktrees.map((f) => path.basename(f.path)));
  for (const [i, f] of worktrees.entries()) {
    const spec = { path: f.path, branch: f.branch, copyEnv: f.copyEnv, dirName: present(dirNames[i], 'folder name') };
    const result = await attachWorktree(present(state.db.getProject(projectId), 'new project'), spec, { notify: false });
    if (result.error) errors.push(`${f.path}: ${result.error}`);
    if (result.warning) warnings.push(`${f.path}: ${result.warning}`);
  }
  return { errors, warnings };
}

/** The row of a project asked for, in a folder of its own under the projects root. */
function newRow({ name, branchName, sharedBranch }: Asked): ProjectInput | { error: string } {
  const slug = uniqueSlug(name);
  const rootDir = projectsRoot();
  const root = path.join(rootDir, slug);
  if (fs.existsSync(root)) {
    return { error: `A folder named "${slug}" already exists in ${rootDir}` };
  }
  const now = new Date().toISOString();
  return { id: crypto.randomUUID(), name, slug, root, status: 'active', sharedBranch, branchName, created: now, modified: now };
}

/** What createProject answers, in the shape its callers read: what only the other answer holds is never there. */
type CreateResult = { error: string; ok?: never; project?: never; errors?: never; warnings?: never } | { ok: boolean; project: ReturnType<typeof loadProjectNode>; errors: string[]; warnings: string[]; error?: never };

export async function createProject(spec?: CreateProjectSpec | null): Promise<CreateResult> {
  const asked = askedProject(spec);
  if ('error' in asked) return { error: asked.error };
  const row = newRow(asked);
  if ('error' in row) return { error: row.error };

  // In-place folders are listed in the brief right away; worktree folders
  // are added after the row exists, since their path is only known once the
  // checkout is made.
  const inPlace = asked.folders.filter((f) => f.mode === 'in-place');
  const failed = makeProject(row, inPlace, asked.template);
  if (failed) return failed;
  insertProjectParts(row, inPlace, asked.template);
  projectCreated(row.id);
  for (const f of inPlace) folderChanged(row.id, { path: f.path, mode: 'in-place' }, 'attached');
  const { errors, warnings } = await attachWorktrees(
    row.id,
    asked.folders.filter((f) => f.mode === 'worktree'),
  );

  // Its plan is in the database from the start; plan files a template brought are read into it.
  const made = state.db.getProject(row.id);
  if (made && state.planMigration) state.planMigration.migrateProject(made);

  state.log.info?.(`[projects] created "${asked.name}" at ${row.root}`);
  refreshPlanWatchers();
  state.notifyRendererProjectsChanged();
  return { ok: true, project: loadProjectNode(row.id), errors, warnings };
}
