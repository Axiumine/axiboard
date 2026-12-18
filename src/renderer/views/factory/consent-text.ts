// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the user agrees to, word for word: the consent dialogs and the Autopilot panel say the same things.

export type ConsentWhat = 'enable' | 'autopilot' | 'merge' | 'unprotected';

export interface ConsentText {
  title: string;
  intro: string;
  points: readonly string[];
  /** The user types the project's name to agree. */
  typed: boolean;
}

/** The six points of the autopilot, in the order the design gives them. */
export const AUTOPILOT_POINTS: readonly string[] = [
  'What starts by itself: marked plan items and todos, issues labeled by people with write access or by trusted bots, and production errors that arrive as such issues.',
  "How far it goes: as far as the project's level, and never a merge below 'Merge when approved'. The mandatory escalations always stop it.",
  'Its limits: the slots, the quota threshold, the jobs a day and, if you set them, the hours in which it may queue new work.',
  'What it needs: Axiboard running. On Windows and Linux it works only while the app is open.',
  'How it stops: the Autopilot switch, Pause and Stop all.',
  'What it never does: choose permissions by itself, run without this consent, or start when the quota cannot be read, unless you allow that.',
];

export const CONSENT_TEXT: Readonly<Record<ConsentWhat, ConsentText>> = {
  enable: {
    title: 'Turn on the factory',
    intro: 'The factory runs coding agents on the folders of this project. By agreeing you accept that:',
    points: [
      'The agents run without asking for permission prompts.',
      'Builders work in separate worktrees, with full permissions there. The CLI is told with tool rules not to run git push or gh, and the factory checks every branch and tag of the remote after every build and stops the job if something of it was pushed. That is a strong deterrent, not a sandbox: a builder runs code and your scripts with your own credentials.',
      'Judges only read: the folder they work in and the job\'s own files, never the usual credential files.',
      'A job stops at the level you choose.',
      "It uses this project's Claude account, and pauses when the quota reaches the threshold you set.",
      'You can turn it off at any time in the Factory settings.',
    ],
    typed: false,
  },
  autopilot: {
    title: 'Turn on the autopilot',
    intro: 'With the autopilot on, the factory starts work without you. By agreeing you accept that:',
    points: AUTOPILOT_POINTS,
    typed: false,
  },
  merge: {
    title: 'Allow merging alone',
    intro: 'At the level Merge when approved the factory merges by itself:',
    points: [
      'It merges the pull requests the approver approves, after the checks pass twice.',
      'It merges only on base branches that require pull requests, and only after 10 jobs of this project were merged.',
      'It never merges into Axiboard\'s own repository in this version.',
    ],
    typed: true,
  },
  unprotected: {
    title: 'Work without branch protection',
    intro: 'The base branch has no protection:',
    points: [
      'A builder could, in theory, push to the base branch.',
      'The factory checks every branch and tag of the remote after every build and stops the job if that happened, but it cannot prevent it.',
    ],
    typed: true,
  },
};
