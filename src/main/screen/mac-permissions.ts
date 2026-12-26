// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What macOS itself has to let the program that sees and acts (mac/screen) do,
// and where the user finds it. Only the user can turn it on.

import type { WhyNotSeen } from './not-seen';

interface Missing {
  /** Has the system tell the user of it, which it does once. */
  ask: { do: 'ask-permission' | 'ask-to-act' };
  what: string;
  /** The page of the settings. */
  place: string;
}

/** By what the program says when one is not there. */
const MISSING = new Map<string, Missing>([
  ['no-permission', { ask: { do: 'ask-permission' }, what: 'look at the screen', place: 'Screen & System Audio Recording' }],
  ['no-accessibility', { ask: { do: 'ask-to-act' }, what: 'use the mouse and the keyboard', place: 'Accessibility' }],
]);

/** Null when it was not done for something else. */
export const missingFor = (why: string): Missing | null => MISSING.get(why) ?? null;

const yetTo = ({ what }: Missing): string => `macOS does not let Axiboard ${what} yet.`;
const inSettings = ({ place }: Missing, name: string): string => `"${name}" in System Settings › Privacy & Security › ${place}`;

/** For the user, who sees it in Axiboard. `name`: what the program is called in the settings; `next`: what they do after that. */
export const turnOn = (missing: Missing, name: string, next = 'press Try again'): string => `${yetTo(missing)} Turn on ${inSettings(missing, name)}, then ${next}.`;

/** The same for who looks: an agent, which tells the user, and the user themselves. */
export const haveTurnedOn = (missing: Missing, name: string): WhyNotSeen => [
  `${yetTo(missing)} The user has to turn on ${inSettings(missing, name)}. To look again after that, call look_at_screen.`, turnOn(missing, name, 'ask again'),
];
