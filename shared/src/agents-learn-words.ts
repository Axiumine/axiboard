// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The words of the Learn dialog and of "From its sessions", for the desktop and the phone.

const LEARN_TITLES = {
  session: 'Learn from a session',
  describe: 'Describe an agent',
  project: 'An agent from a project',
  tidy: 'Tidy up the memory',
  lessons: 'Draw the lessons',
} as const;

/** What a question about a session can write. */
const SESSION_DRAFTS = [
  { id: 'session', name: 'Memories and skills (at most 5)' },
  { id: 'skill', name: 'A skill out of this session' },
] as const;

const LEARN_WORDS = {
  noAgent: 'Create an agent in the Agents tab first.',
  seeFirst: 'You see the text before it is sent.',
  sessionSent: 'The words of the session are sent, without what its tools answered.',
  projectRead: 'Its instruction files and manifests, the latest commit messages and the code graph are read. No file of variables.',
  tidySent: 'The entries that are not pinned are sent. You see them first.',
  describeAsk: 'What should the agent do?',
  preparing: 'Reading what would be sent…',
  sending: 'Waiting for the answer…',
  discard: 'Discard what you changed in this answer?',
  commands: 'Commands, added to its instructions',
  memories: 'First memories, of this project',
  create: 'Create the agent',
} as const;

const LEARNINGS_WORDS = { title: 'From its sessions', meta: 'counted, last 30 days', noted: 'noted', propose: 'Propose a note' } as const;

const count = (value: number): string => value.toLocaleString('en-US');

function maskedText(masked: number): string {
  if (!masked) return '';
  return masked === 1 ? ' 1 secret masked.' : ` ${count(masked)} secrets masked.`;
}

const lessonsText = (phaseTitle: string): string => `The phase “${phaseTitle}”, its items and what was said in its latest sessions.`;

/** Who is asked, under the CLI that was picked. */
const askedWithText = ({ account, provider }: { account: string; provider: string }): string => `With ${account}. The text goes to ${provider}.`;

/** How much goes, and what it costs. */
const sentSizeText = ({ characters, tokens, masked }: { characters: number; tokens: number; masked: number }): string =>
  `${count(characters)} characters, about ${count(tokens)} tokens.${maskedText(masked)} One question with no tool and no file. It counts in the usage of that account; Axiboard cannot tell the exact cost. An answer can take a few minutes.`;

const proposalsText = (kept: number): string => (kept ? 'These wait for your yes with the proposals of the agent. Nothing is used until you accept it.' : 'Nothing new to keep was found.');

const skippedText = (skipped: number): string => `${skipped} left out: known already, or with no passage of the text behind it.`;

/** When no change is on screen any more, of `total`. */
const tidyEndText = (total: number): string => (total ? 'No change is left to look at.' : 'Nothing to tidy was found.');

const changeText = (place: number, total: number, { type, reason }: { type: 'merge' | 'remove'; reason: string }): string => `Change ${place + 1} of ${total}: ${type === 'merge' ? 'merge' : 'remove'}. ${reason}`;

export { LEARN_TITLES, SESSION_DRAFTS, LEARN_WORDS, LEARNINGS_WORDS, lessonsText, askedWithText, sentSizeText, proposalsText, skippedText, tidyEndText, changeText };
