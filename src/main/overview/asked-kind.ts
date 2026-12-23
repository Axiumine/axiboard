// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a session asks the user for, from the words its CLI says it with: a permission, the approval of a plan, or an
// answer. Only the start of the CLIs' own phrases counts, as the agent's words come in the same places. What says
// neither ("Needs your input", "permission prompt", Codex's title) is not guessed.
import { textInTitled, TITLED_NOTICE } from '../harnesses/claude-signals';

export type AskedKind = 'permission' | 'plan' | 'question';

type Phrases = readonly (readonly [start: RegExp, kind: AskedKind])[];

/** Claude Code's notices (OSC 9). */
const NOTICES: Phrases = [
  [/^Claude (?:Code )?needs your approval for the plan\b/, 'plan'],
  [/^Claude (?:Code )?(?:needs your permission\b|wants to enter )/, 'permission'],
];

const PHRASES: Phrases = [
  ...NOTICES,
  // Claude Code's status records (OSC 7501): "approve plan", "approve Bash: ls", "answer: Red or blue?".
  [/^approve plan\b/, 'plan'],
  [/^approve \S/, 'permission'],
  [/^answer: /, 'question'],
  // OpenCode's, and its notices.
  [/^Permission needs input$/, 'permission'],
  [/^Input needs response$/, 'question'],
  // Codex's notices.
  [/^Approval requested\b/i, 'permission'],
  [/^Codex wants to edit /, 'permission'],
  [/^Plan mode prompt: /, 'plan'],
  [/^Question: /, 'question'],
];

/** `title` is the CLI's own for the session, which Claude Code's notices start with: after it may come the text of a question. */
export function askedKindOf(words: string, title: string | null | undefined): AskedKind | null {
  const said = words.trim();
  const isTitled = said.startsWith(TITLED_NOTICE);
  const text = isTitled ? textInTitled(said, title) : said;
  return (isTitled ? NOTICES : PHRASES).find(([start]) => start.test(text))?.[1] ?? null;
}
