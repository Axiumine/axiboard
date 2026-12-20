// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useState, type ReactElement } from 'react';

import { composerOf, wordsRequest } from '@/factory/jobs-model';
import { useFactoryRequest, useFactorySend } from '@/factory/queries';
import type { ComposerMode } from '@axiboard/shared/factory-job-actions';
import type { FactoryActionAnswer, FactoryJobDto, FactoryRemoteAction } from '@axiboard/shared/remote/dto-factory';
import { FactoryWordsSheet } from './FactoryWordsSheet';

type Writing = { job: Pick<FactoryJobDto, 'id' | 'stage'>; mode: ComposerMode };

/**
 * What the user says to a job (an answer, feedback, the changes asked of a spec, the reason to reject it): `ask` opens the box of
 * words with the desktop's label and button, and what is written goes to the computer as the request for that job. The box stays open
 * with the words in it until the computer took the request, and shows its refusal under the words. `element` is the box (nothing
 * while nobody writes), to be drawn once by whoever uses this; `send` and `busy` are the Factory tab's, for the buttons that take no words.
 */
export function useJobWords(projectId: string): {
  ask: (job: Writing['job'], mode: ComposerMode) => void;
  element: ReactElement | null;
  busy: boolean;
  send: (action: FactoryRemoteAction) => Promise<FactoryActionAnswer | null>;
} {
  const { busy, send } = useFactorySend(projectId);
  const words = useFactoryRequest(projectId);
  const [writing, setWriting] = useState<Writing | null>(null);
  const composer = composerOf(writing?.mode ?? 'answer');
  const close = () => { words.clear(); setWriting(null); };
  const sendWords = async (text: string) => {
    if (writing && await words.run(wordsRequest(writing.job, writing.mode, text))) close();
  };
  const element = writing === null ? null : (
    <FactoryWordsSheet
      key={`${writing.job.id}:${writing.mode}`} title={composer.title} message={composer.message} confirm={composer.confirm} destructive={composer.destructive}
      error={words.error} busy={words.busy} onSend={(text) => { void sendWords(text); }} onClose={close}
    />
  );
  return { ask: (job, mode) => { words.clear(); setWriting({ job, mode }); }, element, busy: busy || words.busy, send };
}
