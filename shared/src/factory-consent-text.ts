// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the user agrees to, word for word: the consent dialogs and the level dialog say the same things.
import type { FactoryAutonomy } from './factory-types';
import { autonomyLabel } from './factory-labels';

type ConsentWhat = 'enable' | 'autopilot' | 'merge' | 'unprotected';

interface ConsentText {
  title: string;
  intro: string;
  points: readonly string[];
  /** The user types the project's name to agree. */
  typed: boolean;
}

/** The six points of starting work by itself (L2 and L3), in the order the design gives them. */
const AUTOPILOT_POINTS: readonly string[] = [
  'What starts by itself: marked plan items and todos, issues labeled by people with write access or by trusted bots, and production errors that arrive as such issues.',
  "How far it goes: L2 stops at the pull request; only L3 merges, and only with the project's typed consent. The mandatory escalations always stop it.",
  'Its limits: the slots, the quota threshold, the jobs a day and, if you set them, the hours in which it may queue new work.',
  'What it needs: Axiboard running. On Windows and Linux it works only while the app is open.',
  'How it stops: choose L0 Manual or L1 Assisted, Pause and Stop all.',
  'What it never does: choose permissions by itself, run without this consent, or start when the quota cannot be read, unless you allow that.',
];

/** What merging alone means (L3), in the words of the consent and of the level's dialog. */
const MERGE_POINTS: readonly string[] = [
  'It merges the pull requests the approver approves, after the checks pass twice.',
  'It merges only on base branches that require pull requests: the base protection rules are checked before every merge.',
  'It merges only after 10 jobs of this project were merged.',
  "It never merges into Axiboard's own repository in this version.",
];

interface Capabilities {
  starts: boolean;
  pr: boolean;
  merges: boolean;
}

const CAPABILITIES: Readonly<Record<FactoryAutonomy, Capabilities>> = {
  manual: { starts: false, pr: false, merges: false },
  assisted: { starts: false, pr: true, merges: false },
  pr: { starts: true, pr: true, merges: false },
  merge: { starts: true, pr: true, merges: true },
};

const CAPABILITY_KEYS = ['starts', 'pr', 'merges'] as const;

const GAINS: Readonly<Record<keyof Capabilities, string>> = {
  starts: 'It will start work by itself: marked items, labeled issues and production errors, without you running them.',
  pr: 'A job will go on to the pull request after its spec, with no stop for your approval.',
  merges: 'It will merge the pull requests its approver lets through, with no one to confirm them.',
};

const LOSSES: Readonly<Record<keyof Capabilities, string>> = {
  starts: 'It will stop starting work by itself: marked items, labeled issues and production errors wait until you run them. Jobs already running finish.',
  pr: 'A job will stop after its spec, for you to approve it.',
  merges: 'It will no longer merge: an approved job stops at its pull request, for you to merge.',
};

interface AutonomyChange {
  /** What changes, one line each. */
  points: readonly string[];
  /** What the user should know before work runs by itself or merges: a title and its lines, each. */
  extras: readonly { title: string; points: readonly string[] }[];
  intro: string;
  /** Going to L3: the user types the project's name. */
  typed: boolean;
}

/** What changes when the level goes from `from` to `to`: what will run without the user, or what will stop. */
function autonomyChange(from: FactoryAutonomy, to: FactoryAutonomy, mergedCount: number): AutonomyChange {
  const gained = CAPABILITY_KEYS.filter(key => CAPABILITIES[to][key] && !CAPABILITIES[from][key]);
  const lost = CAPABILITY_KEYS.filter(key => CAPABILITIES[from][key] && !CAPABILITIES[to][key]);
  const label = autonomyLabel(to);
  const extras = [
    ...(gained.includes('starts') ? [{ title: 'While it runs by itself', points: AUTOPILOT_POINTS }] : []),
    ...(gained.includes('merges') ? [{ title: 'Merging alone', points: [...MERGE_POINTS, `Jobs of this project merged so far: ${mergedCount} of 10.`] }] : []),
  ];
  return {
    intro: gained.length > 0 ? `Going up to ${label} changes what runs without you:` : `Going down to ${label} changes what stops:`,
    points: gained.length > 0 ? gained.map(key => GAINS[key]) : lost.map(key => LOSSES[key]),
    extras,
    typed: to === 'merge',
  };
}

const CONSENT_TEXT: Readonly<Record<ConsentWhat, ConsentText>> = {
  enable: {
    title: 'Turn on the factory',
    intro: 'The factory runs coding agents on the folders of this project. By agreeing you accept that:',
    points: [
      'The agents run without asking for permission prompts.',
      'Builders work in separate worktrees, with full permissions there. The CLI is told with tool rules not to run git push or gh, and the factory checks every branch and tag of the remote after every build and stops the job if something of it was pushed. That is a strong deterrent, not a sandbox: a builder runs code and your scripts with your own credentials.',
      'Judges only read: the folder they work in and the job\'s own files, never the usual credential files.',
      'A job stops where the level of autonomy you choose says: after the spec (L0), at the pull request (L1, L2) or after the merge (L3).',
      "It uses this project's Claude account, and pauses when the quota reaches the threshold you set.",
      'You can turn it off at any time in the Factory settings.',
    ],
    typed: false,
  },
  autopilot: {
    title: 'Allow starting work by itself',
    intro: 'At L2 To the pull request and L3 With merge the factory starts work without you. By agreeing you accept that:',
    points: AUTOPILOT_POINTS,
    typed: false,
  },
  merge: {
    title: 'Allow merging alone',
    intro: 'At L3 With merge the factory merges by itself:',
    points: MERGE_POINTS,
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

export { AUTOPILOT_POINTS, MERGE_POINTS, autonomyChange, CONSENT_TEXT };
export type { ConsentWhat, ConsentText, AutonomyChange };
