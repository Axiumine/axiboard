// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The words of a session's alert: the fixed sentences, and what is done to the
// agent's own text before it goes to a screen.

import { stripVTControlCharacters } from 'node:util';
import { redact } from './activity/redact';
import { textInTitled, TITLED_NOTICE } from './harnesses/claude-signals';

export const FINISHED_BODY = 'Finished and is waiting for you';
export const ATTENTION_BODY = 'Needs your input';
/** What a question of Axiboard's own says before its title, by where it is answered: on any device, at the computer alone, or there and on a phone that signs its yes. */
const CONFIRM = {
  anywhere: 'Waits for your answer: ',
  computer: 'Waits for your answer at the computer: ',
  signed: 'Waits for your answer, at the computer or signed on your phone: ',
} as const;

/** How a question of Axiboard's own is told. */
export const confirmWords = (title: string, where: keyof typeof CONFIRM = 'anywhere'): string => CONFIRM[where] + title;

/** Whether these are the words of such a question. */
export const isConfirmWords = (words: string): boolean => Object.values(CONFIRM).some((start) => words.startsWith(start));

/** The characters of the agent's text an alert holds. */
const MAX_CHARS = 200;
/** What is read of a long message: enough for the cut, and short for redact's rules. */
const READ_CHARS = 2000;

/** What is no text besides the terminal's colours and links; a new line stays, for redact's rules. */
const CONTROLS = /[^\P{Cc}\n]/gu;
/** The marks of markdown an agent writes: in an alert they say nothing, and they keep redact from seeing a secret. */
const MARKDOWN = /`|\*\*/g;

/** Without what Claude Code puts before the text of its notices; `title` is its own for the session, which may hold a colon. */
function unprefixed(text: string, title: unknown): string {
  const notice = text.trimStart();
  return notice.startsWith(TITLED_NOTICE) ? textInTitled(notice, title) : text;
}

/** The agent's text on one short line, without the notice's prefix, its secrets masked before the cut. */
export function cleanAlertText(text: string, title?: string | null): string {
  const plain = stripVTControlCharacters(text.slice(0, READ_CHARS)).replace(CONTROLS, ' ');
  const line = redact(unprefixed(plain, title).replace(MARKDOWN, '')).replace(/\s+/g, ' ').trim();
  return Array.from(line).slice(0, MAX_CHARS).join('');
}

/** What is said of an alert: its own words, or the fixed sentence where the user keeps them off. A change to review names its file only. */
export function wordedAs<T extends { kind: string; body: string; diffId?: string | null; quiet?: string }>(alert: T, quoted: boolean): T {
  if (quoted || alert.diffId) return alert;
  if (alert.quiet) return { ...alert, body: alert.quiet };
  return { ...alert, body: alert.kind === 'finished' ? FINISHED_BODY : ATTENTION_BODY };
}
