// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The words of the Ask dialog: the ready questions, an action's prompt as a question, and where the text goes.
import { fillAgentPrompt } from '../../../../shared/src/agent-knowledge';

export const QUICK_QUESTIONS: readonly { name: string; question: string }[] = [
  { name: 'Explain', question: 'Explain this in five lines.' },
  { name: 'Find problems', question: 'What can go wrong with this?' },
  { name: 'Propose a test', question: 'Propose the test that would catch a mistake here.' },
];

/**
 * An action's prompt as the question: the selected text is quoted under it, so the prompt only points at it. With
 * nothing selected the placeholder stays, for the user to write what it is about.
 */
export function actionQuestion(prompt: string, project: string, branch: string, hasSelection: boolean): string {
  return fillAgentPrompt(prompt, { selection: hasSelection ? 'the quoted text' : '{{selection}}', project: project || 'this project', branch: branch || 'the current branch' });
}

export function destinationNote(provider: string, fromProvider: string | null): string {
  if (fromProvider === null) return `The text goes to ${provider}.`;
  if (fromProvider === provider) return `The text goes to ${provider}, which this session already uses.`;
  return `The text goes to ${provider}: this session uses ${fromProvider}.`;
}

export const maskedNote = (masked: number): string => {
  if (masked === 0) return 'No secret was found in it. Read it before you send it: not every secret can be recognised.';
  return masked === 1 ? '1 secret was masked.' : `${masked} secrets were masked.`;
};
