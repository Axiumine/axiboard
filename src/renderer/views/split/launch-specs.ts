// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What each session was launched with, kept in this browser profile (sessionLaunchSpecs.v1, at most 200, the newest):
// the shell writes it at each launch, a split of the session reads it (session-split.ts).

/** Where a session runs: its folder, project and track. */
export interface LaunchTarget {
  projectPath: string;
  projectId: string | null;
  trackId: string | null;
}
/** Launch options as launchNewSession takes them (the New session form's). */
export type LaunchOptions = Record<string, unknown>;
/** What a session was launched with, and where. */
export interface LaunchSpec {
  project: LaunchTarget;
  options: LaunchOptions;
  savedAt: number;
}
export const SESSION_LAUNCH_SPECS_KEY = 'sessionLaunchSpecs.v1';
export const SESSION_LAUNCH_SPECS_MAX = 200;
// Options of one launch only: a split never repeats them.
export const LAUNCH_SPEC_ONE_OFF = ['worktree', 'worktreeName', 'forkFrom', 'resumeExisting', 'scheduleId', 'unattended', 'initialPrompt', 'planItem', 'launch', 'continueFrom', 'agentHow', 'agentFromSessionId'];

export const isLaunchSpecObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);

/** Anything but null and undefined, whose members can be read (whatever it is). */
const hasMembers = (value: unknown): value is Partial<Record<string, unknown>> => value !== null && value !== undefined;

/** A project's or track's id; null when there is none. */
const idOf = (value: unknown): string | null => (typeof value === 'string' && value ? value : null);

/** Where a session goes: its folder, project and track, and nothing else of the object given. */
export function launchSpecTarget(place: unknown): LaunchTarget {
  const at = hasMembers(place) ? place : {};
  return {
    projectPath: typeof at.projectPath === 'string' ? at.projectPath : '',
    projectId: idOf(at.projectId),
    trackId: idOf(at.trackId),
  };
}

/** { id: { project, options, savedAt } }; unreadable or invalid storage reads as none. */
export function readLaunchSpecs(): Record<string, LaunchSpec> {
  let saved: unknown;
  try {
    saved = JSON.parse(localStorage.getItem(SESSION_LAUNCH_SPECS_KEY) || 'null');
  } catch {
    return {};
  }
  if (!isLaunchSpecObject(saved) || !isLaunchSpecObject(saved.specs)) return {};
  const specs: Record<string, LaunchSpec> = {};
  for (const [id, spec] of Object.entries(saved.specs)) {
    if (!isLaunchSpecObject(spec) || !isLaunchSpecObject(spec.options)) continue;
    specs[id] = { project: launchSpecTarget(spec.project), options: spec.options, savedAt: Number(spec.savedAt) || 0 };
  }
  return specs;
}

export function writeLaunchSpecs(specs: Record<string, LaunchSpec>): void {
  try {
    localStorage.setItem(SESSION_LAUNCH_SPECS_KEY, JSON.stringify({ v: 1, specs }));
  } catch {
    // A full or blocked storage: the split falls back to the folder's defaults.
  }
}

/** A copy of launch options without those of one launch only. */
export function cleanLaunchSpec(options: unknown): LaunchOptions {
  const clean: LaunchOptions = { ...(isLaunchSpecObject(options) ? options : {}) };
  for (const key of LAUNCH_SPEC_ONE_OFF) Reflect.deleteProperty(clean, key);
  return clean;
}

/** launchNewSession's hook: what session `id` was launched with, and where. */
export function rememberLaunchSpec(id: unknown, project: unknown, options: unknown): void {
  if (typeof id !== 'string' || !id) return;
  const specs = readLaunchSpecs();
  specs[id] = { project: launchSpecTarget(project), options: cleanLaunchSpec(options), savedAt: Date.now() };
  const newest = Object.entries(specs)
    .sort((a, b) => b[1].savedAt - a[1].savedAt)
    .slice(0, SESSION_LAUNCH_SPECS_MAX);
  writeLaunchSpecs(Object.fromEntries(newest));
}

/** A session that changed id (Codex's real one, a fork) keeps what it was launched with. */
export function rekeyLaunchSpec(oldId: unknown, newId: unknown): void {
  if (typeof oldId !== 'string' || typeof newId !== 'string' || !oldId || !newId || oldId === newId) return;
  const specs = readLaunchSpecs();
  const kept = Object.hasOwn(specs, oldId) ? specs[oldId] : undefined;
  if (!kept) return;
  specs[newId] = kept;
  Reflect.deleteProperty(specs, oldId);
  writeLaunchSpecs(specs);
}
