// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The settings of the Node Knowledge tab (knowledge.ts): each project's, read through what they may hold, and
// the app's own.

import path from 'node:path';
import { fieldsIn, isList, isObject } from '../common/unknown-values';
import { deps } from './knowledge-state';
import type { Dict, KnowledgeSettings, ProjectRow, SavedQuery } from './knowledge-types';

export const SETTINGS_PREFIX = 'knowledge:';
export const GLOBAL_KEY = 'knowledge';
// The folders the last link of each project could not link: the brief says so.
export const LINK_ERRORS_KEY = 'knowledge-link-errors:';
export const INDEX_MODES = new Set<string>(['full', 'moderate', 'fast']);
const TOOL_PROFILES = new Set<string>(['all', 'analysis', 'scout']);
const SAVED_QUERIES_MAX = 100;
// The names CBM makes (from the whole path, for a folder an agent's session indexed) reach this many characters.
const NAME_CBM_MAX = 200;

/** A CBM project name: the app's own (NAME_MAX) or one CBM made from a long path (up to NAME_CBM_MAX). */
export function cleanName(value: unknown): string | null {
  return typeof value === 'string' && value.length <= NAME_CBM_MAX && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(value) ? value : null;
}

function cleanQueries(value: unknown): SavedQuery[] {
  if (!Array.isArray(value)) return [];
  const out: SavedQuery[] = [];
  for (const item of value as ({ query?: unknown; name?: unknown } | null | undefined)[]) {
    if (!item || typeof item.query !== 'string' || !item.query.trim()) continue;
    const name = typeof item.name === 'string' && item.name.trim() ? item.name.trim().slice(0, 80) : item.query.trim().slice(0, 40);
    out.push({ name, query: item.query.slice(0, 4000) });
    if (out.length >= SAVED_QUERIES_MAX) break;
  }
  return out;
}

function cleanMap<T>(value: unknown, clean: (v: unknown) => T | null): Record<string, T> {
  const out: Record<string, T> = {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) return out;
  for (const [key, v] of Object.entries(fieldsIn(value))) {
    if (!path.isAbsolute(key)) continue;
    const c = clean(v);
    if (c != null) out[key] = c;
  }
  return out;
}

const onlyTrue = (value: unknown): true | null => (value === true ? true : null);

/** `value` when it is one of `allowed`, else `fallback`. */
export const allowedOr = (allowed: ReadonlySet<string>, value: unknown, fallback: string): string => (typeof value === 'string' && allowed.has(value) ? value : fallback);

export function normalizeSettings(raw: unknown): KnowledgeSettings {
  const s = fieldsIn(raw);
  return {
    enabled: s.enabled === true,
    mode: allowedOr(INDEX_MODES, s.mode, 'full'),
    toolProfile: allowedOr(TOOL_PROFILES, s.toolProfile, 'all'),
    crossRepo: s.crossRepo !== false,
    autoRefresh: s.autoRefresh !== false,
    names: cleanMap(s.names, cleanName),
    // The folders CBM has a graph of: a name is kept after a delete (the next
    // index reuses it), so a name alone does not say there is one.
    indexed: cleanMap(s.indexed, onlyTrue),
    share: cleanMap(s.share, onlyTrue),
    // The folders that were worktrees when named: their graph goes when they leave the project.
    worktrees: cleanMap(s.worktrees, onlyTrue),
    savedQueries: cleanQueries(s.savedQueries),
  };
}

export function requireProject(projectId: string): ProjectRow {
  const project = deps.db.getProject(projectId);
  if (!project) throw new Error('Project not found');
  return project;
}

export function settingsFor(projectId: string): KnowledgeSettings {
  return normalizeSettings(deps.db.getSetting(SETTINGS_PREFIX + projectId));
}

export function saveSettings(projectId: string, next: unknown): void {
  deps.db.setSetting(SETTINGS_PREFIX + projectId, normalizeSettings(next));
}

export function getSettings(projectId: string) {
  requireProject(projectId);
  return { ok: true, settings: settingsFor(projectId) };
}

export function globalSettings() {
  const s = fieldsIn(deps.db.getSetting(GLOBAL_KEY));
  return { binaryPath: typeof s.binaryPath === 'string' && path.isAbsolute(s.binaryPath) ? s.binaryPath : null };
}

export function linkErrors(projectId: string): Dict {
  const raw = deps.db.getSetting(LINK_ERRORS_KEY + projectId);
  return isObject(raw) && !isList(raw) ? raw : {};
}
