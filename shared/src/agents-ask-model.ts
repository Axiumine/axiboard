// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The words and the plain sums of Ask an agent, the same on the desktop and on a paired device: the ready questions, an
// action's prompt as a question, where the text goes, and the name of the session.

import { fillAgentPrompt } from './agent-knowledge';

/** The most a question and a quoted selection may have, in characters: the engine refuses more. */
const ASK_QUESTION_MAX = 8000;
const ASK_SELECTION_MAX = 200_000;

const QUICK_QUESTIONS: readonly { name: string; question: string }[] = [
  { name: 'Explain', question: 'Explain this in five lines.' },
  { name: 'Find problems', question: 'What can go wrong with this?' },
  { name: 'Propose a test', question: 'Propose the test that would catch a mistake here.' },
];

/**
 * An action's prompt as the question: the selected text is quoted under it, so the prompt only points at it. With
 * nothing selected the placeholder stays, for the user to write what it is about.
 */
function actionQuestion(prompt: string, project: string, branch: string, hasSelection: boolean): string {
  return fillAgentPrompt(prompt, { selection: hasSelection ? 'the quoted text' : '{{selection}}', project: project || 'this project', branch: branch || 'the current branch' });
}

function destinationNote(provider: string, fromProvider: string | null): string {
  if (fromProvider === null) return `The text goes to ${provider}.`;
  if (fromProvider === provider) return `The text goes to ${provider}, which this session already uses.`;
  return `The text goes to ${provider}: this session uses ${fromProvider}.`;
}

function maskedNote(masked: number): string {
  if (masked === 0) return 'No secret was found in it. Read it before you send it: not every secret can be recognised.';
  return masked === 1 ? '1 secret was masked.' : `${masked} secrets were masked.`;
}

/** The longest name given to a session. */
const NAMED = 60;

/** The first line of the question, as main masked it in the first message: the name of the session. */
function askSessionName(prompt: unknown): string {
  const line =
    typeof prompt === 'string'
      ? prompt
          .split('\n', 1)
          .join('')
          .replace(/^Question: /, '')
          .trim()
      : '';
  return line.length > NAMED ? `${line.slice(0, NAMED - 1).trimEnd()}…` : line;
}

export { ASK_QUESTION_MAX, ASK_SELECTION_MAX, QUICK_QUESTIONS, actionQuestion, destinationNote, maskedNote, askSessionName };
