// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The questions the agents still wait on, from every project, above the notifications, as the desktop's centre has them:
// Answer leads to the session and sends nothing, Dismiss takes one out of here.
import type { OpenQuestionDto } from '@axiboard/shared/remote/dto-session-extras';
import { relativeTime } from '@axiboard/shared/session-rows';
import type { KeyBinding } from '../../ui/contract';
import { useLoaded, useShell } from '../../ui/hooks';
import type { ListRow } from '../../ui/kit';
import { attempt, useEvery } from '../attempt';

/** No event tells of an open question. */
const POLL_MS = 5000;

/** None where Settings › Features turns them off. */
export function useOpenQuestions(): { readonly questions: readonly OpenQuestionDto[]; readonly reload: () => void } {
  const loaded = useLoaded('open-questions', async (link) => {
    if (!link.has('get-open-questions')) return [];
    const { values } = await link.request('get-global-settings');
    // As the window reads them: with their words, whatever the phones may have.
    return values.showOpenQuestions === false ? [] : await link.computer('get-open-questions');
  });
  useEvery(POLL_MS, loaded.reload);
  return { questions: loaded.data ?? [], reload: loaded.reload };
}

export function questionRow({ session, text, more, at }: OpenQuestionDto, now: number): ListRow {
  const others = more ? ` (+ ${more} more)` : '';
  return { title: `${session}: ${text}${others}`, detail: relativeTime(new Date(at).toISOString(), now), mark: '…', tone: 'info' };
}

export const questionText = ({ session, project, text }: OpenQuestionDto): string => [project ? `${session} · ${project}` : session, text].join('\n');

/** The keys of the question under the cursor; none for a notification. */
export function useQuestionKeys(question: OpenQuestionDto | undefined, reload: () => void): KeyBinding[] {
  const { link, dialogs } = useShell();
  if (!question) return [];
  const dismiss = async (): Promise<void> => {
    await attempt(dialogs, () => link.request('dismiss-open-question', question.callId));
    reload();
  };
  return [{ key: 'x', label: 'dismiss', run: () => void dismiss() }];
}
