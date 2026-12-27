// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { ReactElement } from 'react';

import { useWriting, type Writing } from '@/factory/job-store';
import { composerOf, wordsRequest } from '@/factory/jobs-model';
import { useFactoryRequest, useFactorySend } from '@/factory/queries';
import type { ComposerMode } from '@axiboard/shared/factory-job-actions';
import type { FactoryActionAnswer, FactoryRemoteAction } from '@axiboard/shared/remote/dto-factory';
import { FactoryWordsSheet } from './FactoryWordsSheet';

/**
 * What the user says to a job (an answer, feedback, the changes asked of a spec, the reason to reject it): `ask` opens the box of
 * words with the desktop's label and button, and what is written goes to the computer as the request for that job. The box stays open
 * with the words in it until the computer took the request, and shows its refusal under the words. `element` is the box (nothing
 * while nobody writes), to be drawn once by whoever uses this; `send` and `busy` are the Factory tab's, for the buttons that take no words.
 * The job, what is said to it and the words are kept in the job store, not here: the tab goes while the computer is gone, and when it is
 * back the box is as the user left it. `owner` names the part of the screen that draws the box (the banner, the list, an open job): the
 * others, which show the same project, draw nothing.
 */
export function useJobWords(
  projectId: string,
  owner: string,
): {
  ask: (job: Writing['job'], mode: ComposerMode) => void;
  element: ReactElement | null;
  busy: boolean;
  send: (action: FactoryRemoteAction) => Promise<FactoryActionAnswer | null>;
} {
  const { busy, send } = useFactorySend(projectId);
  const words = useFactoryRequest(projectId);
  const { writing, start, say, stop } = useWriting(projectId, owner);
  const composer = composerOf(writing?.mode ?? 'answer');
  const close = () => {
    words.clear();
    stop();
  };
  const sendWords = async (text: string) => {
    if (writing && (await words.run(wordsRequest(writing.job, writing.mode, text)))) close();
  };
  const element =
    writing === null ? null : (
      <FactoryWordsSheet
        key={`${writing.job.id}:${writing.mode}`}
        title={composer.title}
        message={composer.message}
        confirm={composer.confirm}
        destructive={composer.destructive}
        text={writing.text}
        onText={say}
        error={words.error}
        busy={words.busy}
        onSend={(text) => {
          void sendWords(text);
        }}
        onClose={close}
      />
    );
  return {
    ask: (job, mode) => {
      words.clear();
      start(job, mode);
    },
    element,
    busy: busy || words.busy,
    send,
  };
}
