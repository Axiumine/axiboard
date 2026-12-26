// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where new projects are made (projects.ts), and the name of each one's folder.

import os from 'os';
import path from 'path';
import { defaultProjectsRootName } from './test-package';
import { state } from './projects-state';
import { shown } from './projects-fs';

// ~/Axiboard, and ~/Axiboard-test in a test package (test-package.ts).
const DEFAULT_ROOT_NAME = defaultProjectsRootName(process.execPath);
const SLUG_MAX = 60;

function expandHome(p: string): string {
  if (p === '~') return os.homedir();
  if (p.startsWith('~' + path.sep) || p.startsWith('~/')) return path.join(os.homedir(), p.slice(2));
  return p;
}

/** Where new projects are created. A global-only setting, like hiddenProjects. */
export function projectsRoot(): string {
  const global = state.db.getSetting?.('global') || {};
  const setting = global['projectsRoot'];
  const configured = typeof setting === 'string' ? setting.trim() : '';
  return configured ? path.resolve(expandHome(configured)) : path.join(os.homedir(), DEFAULT_ROOT_NAME);
}

/** Lowercase, runs of non [a-z0-9] become "-", trimmed, at most SLUG_MAX chars. */
export function slugify(name: unknown): string {
  const words = shown(name || '').toLowerCase().split(/[^a-z0-9]+/);
  const slug = words.filter(Boolean).join('-').slice(0, SLUG_MAX);
  // Words are joined by one "-" each: a cut leaves at most one at the end.
  return slug.endsWith('-') ? slug.slice(0, -1) : slug;
}

/** slugify(name), with -2, -3, … appended while a project already uses it. */
export function uniqueSlug(name: unknown): string {
  const base = slugify(name) || 'project';
  if (!state.db.getProjectBySlug(base)) return base;
  for (let n = 2; ; n++) {
    const candidate = `${base}-${n}`;
    if (!state.db.getProjectBySlug(candidate)) return candidate;
  }
}
