// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What each session was launched with, for a split "like this session", as the desktop app keeps it. The computer holds
// a new session's options until it has written its transcript (get-session-launch): they are read while it is on the
// screen, and kept here.
import { isList } from '@axiboard/shared/is-record';
import { liveFromStates } from '@axiboard/shared/session-rows';
import { cleanLaunchSpec, isLaunchSpecObject, SESSION_LAUNCH_SPECS_MAX, type LaunchOptions } from '@axiboard/shared/session-launch-spec';
import type { Link } from '../../link/link';
import { keptById, type Preferences } from '../../ui/preferences';

const LAUNCHES = keptById<LaunchOptions>('panes.launches', isLaunchSpecObject, SESSION_LAUNCH_SPECS_MAX);

/** What the session was launched with, or nothing. */
export const launchOf = (preferences: Preferences, sessionId: string): LaunchOptions | undefined => preferences.get(LAUNCHES.kept)[sessionId];

/** Keeps the newest ones: the oldest go. */
export function rememberLaunch(preferences: Preferences, sessionId: string, options: LaunchOptions): void {
  LAUNCHES.remember(preferences, sessionId, cleanLaunchSpec(options));
}

/** A session that changed id (Codex's real one, a fork) keeps what it was launched with. */
export function rekeyLaunch(preferences: Preferences, from: string, to: string): void {
  const kept = launchOf(preferences, from);
  if (kept) rememberLaunch(preferences, to, kept);
}

/** Reads the launch the computer still holds, and keeps it. */
export async function noteLaunch(link: Link, preferences: Preferences, sessionId: string): Promise<void> {
  const launch = await link.computer('get-session-launch', sessionId).catch(() => null);
  if (launch?.options) rememberLaunch(preferences, sessionId, launch.options);
}

/** The user took a session that is not running off the screen: the computer need not hold its launch any longer. */
export async function forgetEnded(link: Link, sessionId: string): Promise<void> {
  const states = await link.request('get-session-states').catch(() => null);
  if (!isList(states)) return;
  const state = liveFromStates(states)[sessionId];
  if (!state || state.exited) await link.computer('forget-session-launch', sessionId).catch(() => undefined);
}
