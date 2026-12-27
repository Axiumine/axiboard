// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What init() hands the Worktrees tab, in one place, with what every part of it asks: a project, its settings, and
// whether two paths are the same.

import fs from 'fs';
import os from 'os';
import path from 'path';
import * as gitModule from './git';
import { buildPtyEnv } from './pty-env';
import { normalizeSettings } from './worktree-options';
import type { WorktreeSettings } from './worktree-options';
import type { GitApi, ProjectRow, WorktreeDb, WorktreeInitContext, WorktreeLog, WorktreeProjects } from './worktree-types';

export const git: GitApi = gitModule;

export const SETTINGS_PREFIX = 'worktrees:';

class Given {
  declare db: WorktreeDb;
  declare log: WorktreeLog;
  declare projects: WorktreeProjects;
  declare commandEnv: () => NodeJS.ProcessEnv;
  declare codexHome: () => string;
}

/** Filled by init(): read at the time of use. */
export const given = new Given();

export function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export function init(ctx: WorktreeInitContext): void {
  given.db = ctx.db;
  given.log = ctx.log || console;
  given.projects = ctx.projects;
  // The environment user commands run in; main strips Electron's own variables.
  given.commandEnv = ctx.commandEnv || (() => buildPtyEnv(process.env));
  given.codexHome = ctx.codexHome || (() => process.env.CODEX_HOME || path.join(os.homedir(), '.codex'));
}

// --- Paths ---

export function isDirectory(p: string): boolean {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

export function samePath(a: string, b: string): boolean {
  return given.projects.realOrResolved(a) === given.projects.realOrResolved(b);
}

function expandHome(p: string): string {
  if (p === '~') return os.homedir();
  if (p.startsWith('~/') || p.startsWith('~' + path.sep)) return path.join(os.homedir(), p.slice(2));
  return p;
}

/** A path the user typed: ~ expanded, relative to base, and absolute. */
export function resolveUserPath(value: unknown, base: string): string {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text) return '';
  return path.resolve(base, expandHome(text));
}

// --- Settings ---

export function requireProject(projectId: string): ProjectRow {
  const project = given.db.getProject(projectId);
  if (!project) throw new Error('Project not found');
  return project;
}

export function settingsFor(projectId: string): WorktreeSettings {
  return normalizeSettings(given.db.getSetting(SETTINGS_PREFIX + projectId));
}
