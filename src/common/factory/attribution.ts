// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Text the factory sends out (commit messages, pull request titles and bodies,
// comments) must read as the user's own work: nothing in it says or suggests
// that an assistant wrote it. These checks find what would say so.

const MAX_COMMIT_LENGTH = 150;
// <type>: <subject> and <type>(<scope>): <subject>
const CONVENTIONAL: readonly RegExp[] = [
  /^(?:feat|fix|chore|docs|refactor|ci|test|perf|style|build): \S/,
  /^(?:feat|fix|chore|docs|refactor|ci|test|perf|style|build)\([^()\n]+\): \S/,
];
const MERGE_OR_REVERT = /^(?:Merge|Revert) /;

const ATTRIBUTION_RULES: readonly { problem: string; found: RegExp }[] = [
  { problem: 'It has a Co-Authored-By trailer.', found: /co-authored-by/i },
  {
    problem: 'It names Claude or Anthropic.',
    found: /(?<![a-z])(?:claude|anthropic)(?![a-z])/i,
  },
  { problem: 'It has the robot emoji.', found: /\u{1F916}/u },
  {
    problem: 'It says the text was generated with or by something.',
    found: /(?<![a-z])generated (?:with|by)(?![a-z])/i,
  },
  {
    problem: 'It says the text is AI-generated.',
    found: /(?<![a-z])ai[- ]generated(?![a-z])/i,
  },
];

/** What in `text` says or suggests that an assistant wrote it. Empty when nothing does. */
function attributionProblems(text: string): string[] {
  return ATTRIBUTION_RULES.filter((rule) => rule.found.test(text)).map((rule) => rule.problem);
}

/** What is wrong with a commit message: attribution always, the format and the length for `conventional`. */
function commitProblems(message: string, style: 'conventional' | 'free'): string[] {
  const problems = attributionProblems(message);
  if (style === 'free') return problems;
  // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- fixed, anchored patterns with no nested quantifier
  if (!MERGE_OR_REVERT.test(message) && !CONVENTIONAL.some((format) => format.test(message))) {
    problems.push(
      'The subject is not <type>(<scope>): <subject>, with a type of feat, fix, chore, docs, refactor, ci, test, perf, style or build.',
    );
  }
  if (message.trimEnd().length > MAX_COMMIT_LENGTH) {
    problems.push(`The message is longer than ${MAX_COMMIT_LENGTH} characters.`);
  }
  return problems;
}

export { attributionProblems, commitProblems };
