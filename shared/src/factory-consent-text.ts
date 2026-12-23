// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the user agrees to, word for word: the consent dialogs and the level dialog say the same things.
import type { FactoryAutonomy } from './factory-types';
import { autonomyLabel } from './factory-labels';

type ConsentWhat = 'enable' | 'autopilot' | 'merge' | 'unprotected';

/** A titled list of lines, shown under the points of a consent or of a change of level. */
interface TextBlock {
  title: string;
  points: readonly string[];
}

interface ConsentText {
  title: string;
  intro: string;
  points: readonly string[];
  /** More that the user reads before agreeing, each under its own title (the risks of merging alone). */
  extras?: readonly TextBlock[];
  /** The user types the project's name to agree. */
  typed: boolean;
}

/** The six points of starting work by itself (L2 and L3), in the order the design gives them. */
const AUTOPILOT_POINTS: readonly string[] = [
  'What starts by itself: marked plan items and todos, issues labeled by people with write access or by trusted bots, and production errors that arrive as such issues.',
  "How far it goes: L2 stops at the pull request; only L3 merges, and only with the project's typed consent. At L2 a change to delicate files (CI, dependencies, migrations, payments and the like) still waits for you; at L3 nothing does.",
  'Its limits: the slots, the quota threshold, the jobs a day and, if you set them, the hours in which it may queue new work.',
  'What it needs: Axiboard running. On Windows and Linux it works only while the app is open.',
  'How it stops: choose L0 Manual or L1 Assisted, Pause and Stop all.',
  'What it never does: choose permissions by itself, run without this consent, or start when the quota cannot be read, unless you allow that.',
];

/** What merging alone means (L3), in the words of the consent and of the level's dialog. */
const MERGE_POINTS: readonly string[] = [
  'It merges the pull requests the approver approves, after the checks pass twice.',
  'It merges into any base branch it works on, also one that does not require pull requests. GitHub still has the last word: it does not merge what its rules refuse.',
  'It merges also a job that went on with an answer of its own, because nobody answered its question. A choice that cannot be undone still waits for you. The notice of the merge says which answer.',
  'It merges also a change to delicate files (CI, dependencies, migrations, shared code, authentication, payments) and one too long for the reviewers to read whole. The notice of the merge names the delicate ones.',
  'What the approver does not let through goes back to the builder, not to you. A job stops for you only when the factory finds no way on: its rounds are used up, GitHub refuses the merge, or the folder has no GitHub remote.',
];

/** What merging alone risks, in plain words: shown under "The risks" when the user goes to L3 and in the consent that allows it. */
const MERGE_RISKS: TextBlock = {
  title: 'The risks',
  points: [
    'Nobody reads a change before it is on the base branch. The reviewers are agents, and they can miss the same mistake as the builder.',
    "The checks are only as good as the project's tests: with few tests, wrong code can pass them.",
    'Other jobs build on what was merged, so a mistake found late costs more to undo.',
    'Where a merge deploys, a mistake goes live.',
    'A merge is undone with git revert. Each merge sends you a notice that says how to undo it.',
  ],
};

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
  extras: readonly TextBlock[];
  intro: string;
  /** Going to L3: the user types the project's name. */
  typed: boolean;
}

/** What changes when the level goes from `from` to `to`: what will run without the user, or what will stop. */
function autonomyChange(from: FactoryAutonomy, to: FactoryAutonomy): AutonomyChange {
  const gained = CAPABILITY_KEYS.filter(key => CAPABILITIES[to][key] && !CAPABILITIES[from][key]);
  const lost = CAPABILITY_KEYS.filter(key => CAPABILITIES[from][key] && !CAPABILITIES[to][key]);
  const label = autonomyLabel(to);
  const extras = [
    ...(gained.includes('starts') ? [{ title: 'While it runs by itself', points: AUTOPILOT_POINTS }] : []),
    ...(gained.includes('merges') ? [{ title: 'Merging alone', points: MERGE_POINTS }, MERGE_RISKS] : []),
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
    extras: [MERGE_RISKS],
    typed: true,
  },
  unprotected: {
    title: 'Work without branch protection',
    intro: 'The base branch has no protection:',
    points: [
      'A builder could, in theory, push to the base branch.',
      'The factory checks every branch and tag of the remote after every build and stops the job if that happened, but it cannot prevent it.',
      'At L3 With merge the factory merges into it by itself, as into any other.',
    ],
    typed: true,
  },
};

/** What the Factory tab says before the factory is turned on, and the button that opens its consent. */
const INTRO_TEXT = {
  title: 'Software factory',
  paragraphs: [
    'The factory takes a piece of work (a plan item, a todo or a GitHub issue) from intake to a pull request, alone: it writes the spec, builds the change in a worktree, runs your checks, has it reviewed and goes as far as the level you choose.',
    'Nothing runs until you enable it, and you can pause or stop it at any time.',
  ],
  enable: 'Enable the factory...',
} as const;

/** The button that gives a consent. */
const AGREE_LABEL = 'I agree';

/** The label of the field where the project's name is typed to agree. */
const TYPED_LABEL = 'Type the project name to confirm';

interface ConsentRowText {
  what: Exclude<ConsentWhat, 'enable'>;
  /** The button that asks for the consent; the autopilot's is the level of autonomy. */
  allow: string | null;
  revoke: string;
}

/** The consents of the settings: the button that gives each, and the one that takes it back. */
const CONSENT_ROW_TEXT: readonly ConsentRowText[] = [
  { what: 'merge', allow: 'Allow merging alone...', revoke: 'Revoke merging alone' },
  { what: 'unprotected', allow: 'Work without branch protection...', revoke: 'Revoke working without branch protection' },
  { what: 'autopilot', allow: null, revoke: 'Revoke the autopilot consent' },
];

/** The button that turns the factory off, and what it asks first. */
const TURN_OFF_TEXT = { button: 'Turn the factory off', question: 'Turn the factory off for this project?' } as const;

/** What the engine answers when the level changed while the user was reading the change. */
const LEVEL_CHANGED = 'The level is now';

/** Why "Apply and run" is off: it queues only what is marked. */
const NOTHING_MARKED = 'Nothing is marked: mark items in the plan, the todos or the issues, or use Run the queue.';

/** The button that applies a level and queues the marked work. */
function runLabel(marked: number): string {
  if (marked === 0) return 'Apply and run the marked items now';
  const items = marked === 1 ? 'item' : 'items';
  return `Apply and run ${marked} marked ${items} now`;
}

/** The first line of the confirmation of a level: where it comes from, then what changes. */
function fromLine(from: FactoryAutonomy, change: Pick<AutonomyChange, 'intro'>): string {
  return `From ${autonomyLabel(from)}. ${change.intro}`;
}

export {
  AGREE_LABEL, AUTOPILOT_POINTS, CONSENT_ROW_TEXT, CONSENT_TEXT, INTRO_TEXT, LEVEL_CHANGED, MERGE_POINTS, MERGE_RISKS, NOTHING_MARKED, TURN_OFF_TEXT, TYPED_LABEL, autonomyChange, fromLine, runLabel,
};
export type { AutonomyChange, ConsentRowText, ConsentText, ConsentWhat, TextBlock };
