// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An engine and dialogs that answer what a test says, and the computer's settings as they start.
import type { GlobalSettingsInfo } from '@axiboard/shared/remote/dto-review';
import { effectiveGlobalValues } from '@axiboard/shared/settings-model';
import type { Link } from '../../../src/link/link';
import type { Choice, Dialogs } from '../../../src/ui/contract';

export const infoWith = (values: Record<string, unknown> = {}, options: Record<string, unknown> = {}): GlobalSettingsInfo =>
  ({
    values: { ...effectiveGlobalValues({}, {}), ...values },
    options: {
      harnesses: [
        { id: 'claude', label: 'Claude Code', enabled: true },
        { id: 'codex', label: 'Codex', enabled: true },
      ],
      shellProfiles: [{ id: 'zsh', name: 'zsh' }],
      terminalEngine: { engine: 'inside' },
      templatesDir: null,
      ...options,
    },
  }) as unknown as GlobalSettingsInfo;

export type Answers = Record<string, (...params: unknown[]) => unknown>;

/** A Link that has the methods of `answers`, and keeps what was asked. */
export function fakeLink(answers: Answers): { link: Link; asked: unknown[][] } {
  const asked: unknown[][] = [];
  const request = async (method: string, ...params: unknown[]): Promise<unknown> => {
    asked.push([method, ...params]);
    const answer = answers[method];
    if (!answer) throw new Error(`No ${method}`);
    return answer(...params);
  };
  return { link: { request, has: (method: string) => method in answers } as unknown as Link, asked };
}

export interface Shown {
  readonly title: string;
  readonly choices?: readonly Choice[];
  readonly initial?: string | undefined;
  readonly multiline?: boolean | undefined;
}

/** Dialogs that answer in turn with `replies`: a string or null for a pick or a prompt, a boolean for a confirm. */
export function fakeDialogs(...replies: (string | boolean | null)[]): { dialogs: Dialogs; shown: Shown[]; notices: string[] } {
  const shown: Shown[] = [];
  const notices: string[] = [];
  const reply = async (asked: Shown): Promise<never> => {
    shown.push(asked);
    return replies.shift() as never;
  };
  return { dialogs: { confirm: reply, prompt: reply, pick: reply, notice: (text) => void notices.push(text) }, shown, notices };
}
