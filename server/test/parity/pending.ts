// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the terminal interface does not have yet of the desktop app's channels and of a phone's methods (parity.test.ts).
// A name leaves these lists when the interface names it, or goes to excluded.ts with why a terminal does not have it.

/** The phone's methods whose view is being written. Empty before a release. */
export const PENDING: readonly string[] = [];

/**
 * What the phases of the plan to mirror the desktop app still have to bring, by phase. It does not stop a release yet. It
 * must be empty when the last phases, 11 and 13, are done: the last of the two takes it away.
 */
export const PENDING_BY_PHASE: Readonly<Record<2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 13 | 14, readonly string[]>> = {
  // Sessions on screen
  2: [],
  // Lists and chat
  3: [],
  // Agents
  4: [],
  // Git
  5: [],
  // GitHub and GitLab
  6: [],
  // Files and editor
  7: [],
  // Projects, Overview and knowledge
  8: [],
  // Work
  9: [],
  // Settings
  10: [],
  // Voice
  11: [
    'patch-setting',
    'confirmation-in-sight',
    'get-listening',
    'listening-changed',
    'open-voice-command',
    'close-microphone',
    'open-dictation',
    'end-dictation',
    'put-dictated',
    'dictation-heard',
    'get-microphone-wanted',
    'microphone-wanted',
    'microphone-heard',
    'microphone-lost',
    'microphone-devices-changed',
    'get-speech',
    'speech-changed',
    'download-speech-engine',
    'cancel-speech-download',
    'delete-speech-engine',
    'use-speech-engine',
    'start-dictation',
    'send-dictation-piece',
    'finish-dictation',
    'cancel-dictation',
    'get-dictation',
    'get-voice',
    'pause-voice-plan',
    'stop-voice-plan',
    'app-command-asked',
    'answer-app-command',
    'get-voice-turns',
    'say-to-voice',
    'pick-for-voice',
    'voice-list-in-sight',
    'stop-voice-thinking',
    'voice-turns-changed',
    'get-local-model',
    'download-local-model',
    'cancel-local-model-download',
    'try-local-model',
    'local-model-changed',
    'get-voice-board',
    'voice-board-changed',
    'voice-plan-in-sight',
    'approve-voice-plan',
    'act-on-voice-plan',
    'get-voice-thinkers',
    'voice-thinkers-changed',
    'disallow-voice-thinker',
  ],
  // What main brought in after 2.1.8
  13: [],
  // What main brought in on 2 January, by view. What has no channel of its own is said in the comments.
  14: [
    // Sessions and Projects lists (the desktop's Projects tab): the search's Match case, Whole word and Regular expression,
    // which ask the computer. With no channel: the view "By agent", rows of three lines, Needs you that folds.
    'find-sessions',
    // The session map, a view of its own: who started whom, the questions to agents, the files and the pages.
    'get-session-map',
    // With no channel: in the menus that start a session, the mode each CLI starts with, and "this folder".
    // The Chat of a session (the desktop's composer): before it sends, it looks whether a menu covers the prompt.
    'look-at-prompt',
  ],
};
