// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The checks of what a phone starts a session with (remote-api.ts, remote-handoff.ts).

import { isPath, isPlainObject, isText, oneOf, optional, type Check } from './remote-checks';

const isId = isText(200);

// Any CLI the desktop has registered, or a plain terminal.
export const isLaunchRuntime: Check = (r) =>
  r === 'terminal' ||
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- lazy, as it was: the CLIs are asked for when a phone names one
  (require('./harnesses') as { allHarnesses(): { id: string; buildLaunchArgs?: unknown }[] }).allHarnesses().some((h) => h.id === r && h.buildLaunchArgs);

/** Started on a phase or a todo of the project's plan, or on an issue, a pull request or a merge request (LINK_FILES, projects-plan-sessions.ts). */
const isPlanItem: Check = (p) => isPlainObject(p) && oneOf('plan', 'todos', 'issues', 'gitlab-mrs', 'gitlab-issues', 'github-pulls')(p.file) && isText(2000)(p.itemText);

/** What a launch may say besides its mode, each field with its check, in the order they are looked at. */
const LAUNCH_FIELDS: readonly (readonly [string, Check])[] = [
  ['sessionId', isId],
  ['projectPath', isPath],
  ['projectId', isId],
  ['trackId', isId],
  ['runtime', isLaunchRuntime],
  ['initialPrompt', isText(100000)],
  ['options', isPlainObject],
  // Started on a phase or a todo of the project's plan, or by a schedule.
  ['planItem', isPlanItem],
  ['scheduleId', isId],
];

export const isLaunchSpec: Check = (v) => isPlainObject(v) && oneOf('new', 'resume', 'fork')(v.mode) && LAUNCH_FIELDS.every(([name, check]) => optional(check)(v[name]));
