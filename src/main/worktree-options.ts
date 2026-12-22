// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A project's Worktrees settings and how what is saved of them is cleaned (worktrees.ts keeps them).
import path from 'path';
import { fieldsOf, isList } from '../common/unknown-values';

export const DEFAULT_PATH_TEMPLATE = '$BASE_PATH.worktrees/$REF_NAME';
const START_OPTIONS = new Set(['none', 'claude', 'codex', 'opencode', 'terminal']);
const SORT_ORDERS = new Set(['default', 'modifiedDesc', 'modifiedAsc', 'createdDesc', 'createdAsc', 'nameAsc', 'nameDesc', 'changesFirst']);
const PATTERN_MAX = 50;
const PATTERN_LENGTH_MAX = 200;
const COMMAND_LENGTH_MAX = 2000;

/** Patterns are relative to the repository and stay inside it. */
function staysInside(pattern: string): boolean {
  return !path.posix.isAbsolute(pattern) && !/^[A-Za-z]:/.test(pattern) && !pattern.split('/').includes('..');
}

function cleanPatterns(value: unknown): string[] {
  const text = typeof value === 'string' ? value : '';
  const list: unknown[] = Array.isArray(value) ? value : text.split('\n');
  const out: string[] = [];
  for (const item of list) {
    const pattern = typeof item === 'string' ? item.trim().replace(/\\/g, '/') : '';
    if (!pattern || pattern.length > PATTERN_LENGTH_MAX || !staysInside(pattern)) continue;
    if (!out.includes(pattern)) out.push(pattern);
    if (out.length >= PATTERN_MAX) break;
  }
  return out;
}

function cleanCommand(value: unknown): string {
  return typeof value === 'string' ? value.trim().slice(0, COMMAND_LENGTH_MAX) : '';
}

/** A project's Worktrees settings, cleaned. */
export interface WorktreeSettings {
  pathTemplate: string;
  copyPatterns: string[];
  copyIgnores: string[];
  postCreateCmd: string;
  /** Whether it runs too in the worktrees start_session makes: off until turned on at this computer. */
  postCreateForAgents: boolean;
  preRemoveCmd: string;
  startAfterCreate: string;
  sortOrder: string;
  collapsedGroups: string[];
}

export function normalizeSettings(raw?: unknown): WorktreeSettings {
  const source = fieldsOf(raw);
  const template = typeof source.pathTemplate === 'string' && source.pathTemplate.trim()
    ? source.pathTemplate.trim().slice(0, 500)
    : DEFAULT_PATH_TEMPLATE;
  return {
    pathTemplate: template,
    copyPatterns: cleanPatterns(source.copyPatterns),
    copyIgnores: cleanPatterns(source.copyIgnores),
    postCreateCmd: cleanCommand(source.postCreateCmd),
    postCreateForAgents: source.postCreateForAgents === true,
    preRemoveCmd: cleanCommand(source.preRemoveCmd),
    startAfterCreate: typeof source.startAfterCreate === 'string' && START_OPTIONS.has(source.startAfterCreate) ? source.startAfterCreate : 'none',
    sortOrder: typeof source.sortOrder === 'string' && SORT_ORDERS.has(source.sortOrder) ? source.sortOrder : 'default',
    collapsedGroups: isList(source.collapsedGroups) ? source.collapsedGroups.filter((id): id is string => typeof id === 'string' && id.length < 1000).slice(0, 100) : [],
  };
}

/** What createWorktree says of the post-create command: what it is, and whether it runs for an agent's worktree too. */
export function postCreateOf({ postCreateCmd, postCreateForAgents }: WorktreeSettings): Pick<WorktreeSettings, 'postCreateCmd' | 'postCreateForAgents'> {
  return { postCreateCmd, postCreateForAgents };
}
