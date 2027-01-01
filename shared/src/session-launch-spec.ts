// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What of a session's launch a split "like this session" repeats: its options, without those of one launch only (a new
// worktree, a fork, a resume, a schedule's, a first prompt, a plan item). The desktop and the terminal keep them each in
// their own storage.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.

/** Launch options as a launch takes them (the New session form's). */
export type LaunchOptions = Record<string, unknown>;

/** How many launches a storage of them keeps: the newest. */
const SESSION_LAUNCH_SPECS_MAX = 200;
// Options of one launch only: a split never repeats them.
const LAUNCH_SPEC_ONE_OFF = ['worktree', 'worktreeName', 'forkFrom', 'resumeExisting', 'scheduleId', 'unattended', 'initialPrompt', 'planItem', 'launch', 'continueFrom', 'agentHow', 'agentFromSessionId'];

const isLaunchSpecObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);

/** A copy of launch options without those of one launch only. */
function cleanLaunchSpec(options: unknown): LaunchOptions {
  const clean: LaunchOptions = { ...(isLaunchSpecObject(options) ? options : {}) };
  for (const key of LAUNCH_SPEC_ONE_OFF) Reflect.deleteProperty(clean, key);
  return clean;
}

export { LAUNCH_SPEC_ONE_OFF, SESSION_LAUNCH_SPECS_MAX, cleanLaunchSpec, isLaunchSpecObject };
