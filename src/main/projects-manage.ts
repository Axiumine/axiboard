// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Changing and removing a project (projects.ts): its fields, its place in the Starred section, its picture.

import fs from 'fs';
import { decodeIcon, decodeKeptIcon, findIcon, iconDataUrl, removeIcons, writeIcon } from './project-icons';
import { runsInServer } from './data-lock';
import { askBeforeDelete } from './project-hooks';
import { isList, messageOf as errMessage } from '../common/unknown-values';
import { state } from './projects-state';
import { PROJECT_STATUSES, shown } from './projects-fs';
import { folderChanged, projectDeleted } from './projects-events';
import { syncProjectBrief } from './projects-brief';
import { loadProjectNode, projectIconsDir } from './projects-nodes';
import { normalizeCwdWithinProject } from './projects-tracks';
import { exportPlanBeforeDelete } from './projects-plan-export';
import { refreshPlanWatchers } from './projects-plan-watch';
import type { Patch, ProjectRow } from './projects-types';

interface ProjectPatch {
  name?: unknown;
  status?: unknown;
  sharedBranch?: unknown;
  starred?: unknown;
  branchName?: unknown;
  defaultCwd?: unknown;
  claudeConfigDir?: unknown;
  snoozedUntil?: unknown;
}

type Snooze = { snoozedUntil: string | null; snoozedAt: string | null } | { error: string };

/** The same instant again keeps the original snoozedAt, so a repeated click does not churn the row. */
function snoozedAt(row: ProjectRow, wake: number): string {
  const sameWake = row.snoozedUntil && Date.parse(row.snoozedUntil) === wake && row.snoozedAt;
  return sameWake || new Date().toISOString();
}

/**
 * A snooze is a wake time in the future, or null to wake now. Only visibility
 * changes: sessions keep running.
 */
function normalizeSnooze(row: ProjectRow, value: unknown, status: unknown): Snooze {
  if (value === null || value === '') return { snoozedUntil: null, snoozedAt: null };
  const wake = typeof value === 'string' ? Date.parse(value) : Number.NaN;
  if (!Number.isFinite(wake)) return { error: 'Wake time must be an ISO date' };
  if (wake <= Date.now()) return { error: 'Wake time must be in the future' };
  if (status === 'done') return { error: 'A finished project cannot be snoozed' };
  return { snoozedUntil: new Date(wake).toISOString(), snoozedAt: snoozedAt(row, wake) };
}

/** One field of a project's patch into the row's: why it is refused, or undefined. */
type PatchStep = (row: ProjectRow, patch: ProjectPatch, clean: Patch) => string | undefined;

const nameStep: PatchStep = (_row, patch, clean) => {
  if (typeof patch.name !== 'string') return undefined;
  const name = patch.name.trim();
  if (!name) return 'Project name is required';
  clean['name'] = name;
  return undefined;
};

const statusStep: PatchStep = (_row, patch, clean) => {
  if (patch.status === undefined) return undefined;
  if (typeof patch.status !== 'string' || !PROJECT_STATUSES.has(patch.status)) return `Unknown status: ${shown(patch.status)}`;
  clean['status'] = patch.status;
  return undefined;
};

const flagStep: PatchStep = (row, patch, clean) => {
  if (patch.sharedBranch !== undefined) clean['sharedBranch'] = !!patch.sharedBranch;
  if (patch.starred !== undefined) {
    const starred = !!patch.starred;
    clean['starred'] = starred;
    // Starred or unstarred, it loses its place: starred again, it comes after the ordered ones.
    if (starred !== !!row.starred) clean['starRank'] = null;
  }
  return undefined;
};

const branchStep: PatchStep = (_row, patch, clean) => {
  if (patch.branchName !== undefined) {
    clean['branchName'] = typeof patch.branchName === 'string' && patch.branchName.trim() ? patch.branchName.trim() : null;
  }
  return undefined;
};

const cwdStep: PatchStep = (row, patch, clean) => {
  if (patch.defaultCwd === undefined) return undefined;
  const cwd = normalizeCwdWithinProject(row, patch.defaultCwd);
  if (cwd.error) return cwd.error;
  clean['defaultCwd'] = cwd.cwd;
  return undefined;
};

const accountStep: PatchStep = (_row, patch, clean) => {
  if (patch.claudeConfigDir === undefined) return undefined;
  const account = patch.claudeConfigDir || null;
  if (account !== null && !state.isClaudeAccount(account)) return 'This Claude folder is not known. Add it first.';
  clean['claudeConfigDir'] = account;
  return undefined;
};

const snoozeStep: PatchStep = (row, patch, clean) => {
  if (patch.snoozedUntil !== undefined) {
    const snooze = normalizeSnooze(row, patch.snoozedUntil, clean['status'] || row.status);
    if ('error' in snooze) return snooze.error;
    Object.assign(clean, snooze);
  } else if (clean['status'] === 'done' && row.snoozedUntil) {
    // Finishing a project ends its snooze; Done is not a place to wake up into.
    clean['snoozedUntil'] = null;
    clean['snoozedAt'] = null;
  }
  return undefined;
};

// In this order: the first refusal is the answer, and the snooze reads the new status.
const PATCH_STEPS = [nameStep, statusStep, flagStep, branchStep, cwdStep, accountStep, snoozeStep];

/** The columns a patch changes, or why it is refused. */
function cleanPatch(row: ProjectRow, patch: ProjectPatch): { clean: Patch; error?: undefined } | { error: string } {
  const clean: Patch = {};
  for (const step of PATCH_STEPS) {
    const error = step(row, patch, clean);
    if (error !== undefined) return { error };
  }
  return { clean };
}

export function updateProject(id: string, patch?: ProjectPatch | null) {
  const row = state.db.getProject(id);
  if (!row) return { error: 'Project not found' };
  const cleaned = cleanPatch(row, patch ?? {});
  if (cleaned.error !== undefined) return { error: cleaned.error };
  const { clean } = cleaned;
  if (!Object.keys(clean).length) return { ok: true, project: loadProjectNode(id) };
  // A star is not work on the project: it leaves the modified time alone.
  if (Object.keys(clean).some((key) => key !== 'starred' && key !== 'starRank')) clean['modified'] = new Date().toISOString();
  state.db.updateProject(id, clean);
  // The brief's title comes from the project name, so a rename rewrites it.
  if (clean['name']) syncProjectBrief(id).catch((err: unknown) => state.log.error?.('[projects] could not retitle the brief', err));
  state.notifyRendererProjectsChanged();
  return { ok: true, project: loadProjectNode(id) };
}

/**
 * The Starred section in the order given, from a drag in the sidebar or on a
 * phone (pinned-order.js): the first one is 0. A project not starred keeps no
 * place. Like a star, an order is not work on a project.
 */
export function setStarredOrder(ids: unknown) {
  if (!isList(ids)) return { error: 'The order is a list of projects' };
  const rows = ids.map((id) => (typeof id === 'string' ? state.db.getProject(id) : null)).filter((row): row is ProjectRow => !!row);
  if (rows.length !== ids.length) return { error: 'Unknown project in the order' };
  rows.forEach((row, rank) => {
    if (row.starred) state.db.updateProject(row.id, { starRank: rank });
  });
  state.notifyRendererProjectsChanged();
  return { ok: true };
}

/**
 * The project's picture: a base64 PNG the window made (src/common/project-icon.ts),
 * on a server a small picture as it is, or null to show the initials again. Like a
 * star, it is not work on the project: the modified time stays.
 */
export function setProjectIcon(id: string, png: unknown) {
  const row = state.db.getProject(id);
  if (!row) return { error: 'Project not found' };
  let version: string | null = null;
  if (png !== null) {
    const decoded = runsInServer() ? decodeKeptIcon(png) : decodeIcon(png);
    if ('error' in decoded) return { error: decoded.error };
    try {
      version = writeIcon(projectIconsDir(), id, decoded.bytes);
    } catch (err) {
      return { error: `Could not save the icon: ${errMessage(err)}` };
    }
  }
  state.db.updateProject(id, { icon: version });
  try {
    removeIcons(projectIconsDir(), id, version);
  } catch (err) {
    state.log.error?.('[projects] could not remove an old icon', err);
  }
  state.notifyRendererProjectsChanged();
  return { ok: true, project: loadProjectNode(id) };
}

/** The picture as a data: URL, for a phone, which cannot read the file. */
export function projectIcon(id: string) {
  const row = state.db.getProject(id);
  if (!row) return { error: 'Project not found' };
  const file = findIcon(projectIconsDir(), id, row.icon);
  if (!file) return { ok: true, icon: null, dataUrl: null };
  return { ok: true, icon: row.icon, dataUrl: iconDataUrl(fs.readFileSync(file)) };
}

function removeAllIcons(id: string): void {
  try {
    removeIcons(projectIconsDir(), id);
  } catch (err) {
    state.log.error?.('[projects] could not remove the icon', err);
  }
}

/** Rows and its picture only. The folder on disk and every session stay. */
export function deleteProject(id: string) {
  const row = state.db.getProject(id);
  if (!row) return { error: 'Project not found' };
  const before = askBeforeDelete(row);
  if ('error' in before) return { error: before.error };
  const folders = state.db.listProjectFolders(id);
  // Its plan is only in the database: kept as files first, or the project stays.
  const kept = exportPlanBeforeDelete(row);
  if ('error' in kept) return { error: kept.error };
  state.db.deleteProject(id, before.clean);
  removeAllIcons(id);
  state.log.info?.(`[projects] removed "${row.name}" (folder kept at ${row.root})`);
  for (const folder of folders) folderChanged(id, folder, 'detached');
  projectDeleted(id, row.root);
  refreshPlanWatchers();
  state.notifyRendererProjectsChanged();
  return { ok: true, root: row.root, ...(kept.dir ? { planExport: kept.dir } : {}) };
}
