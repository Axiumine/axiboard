// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The commands, places and sessions the stand-ins of Go to File's tests (quick-open.test.tsx) offer: running one records a name in `ran`.

interface Recorder {
  ran: string[];
}

/** A command that only records that it ran, as `name`. */
const recording = (recorder: Recorder, name: string, command: { id: string; label: string; group: string; keys?: string }) => ({
  keys: '',
  ...command,
  run: () => {
    recorder.ran.push(name);
  },
});

/** The palette's commands for where the user is. */
export const startCommands = (recorder: Recorder) => [recording(recorder, 'settings', { id: 'settings', label: 'Settings', group: 'App' }), recording(recorder, 'improve', { id: 'improve-prompt', label: 'Improve prompt', group: 'Session', keys: '⇧⌘B' })];

/** The app's own commands (palette-commands' appCommands). */
export const appCommandsOf = (recorder: Recorder) => () => [recording(recorder, 'updates', { id: 'app:check-updates', label: 'Check for updates', group: 'App' })];

/** The places and the open sessions (palette-jumps). */
export const paletteJumpsOf = (recorder: Recorder) => ({
  paletteJumps: () => [recording(recorder, 'api', { id: 'project:p2', label: 'Go to project Api', group: 'Projects' })],
  sessionsByName: () => ['Fix login', 'Plan the release'].map((label) => recording(recorder, label, { id: `session:${label}`, label, group: 'Sessions' })),
});
