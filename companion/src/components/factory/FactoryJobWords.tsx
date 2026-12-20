// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useState, type ReactElement } from 'react';

import { TextPrompt } from '@/components/TextPrompt';
import { composerOf, hasWords, wordsRequest } from '@/factory/jobs-model';
import { useFactorySend } from '@/factory/queries';
import type { ComposerMode } from '@axiboard/shared/factory-job-actions';
import type { FactoryActionAnswer, FactoryJobDto, FactoryRemoteAction } from '@axiboard/shared/remote/dto-factory';

type Writing = { job: Pick<FactoryJobDto, 'id' | 'stage'>; mode: ComposerMode };

/**
 * What the user says to a job (an answer, feedback, the changes asked of a spec, the reason to reject it): `ask` opens the box of
 * words with the desktop's label and button, and what is written goes to the computer as the request for that job. `element` is the
 * box, to be drawn once by whoever uses this; `send` and `busy` are the Factory tab's, for the buttons that take no words.
 */
export function useJobWords(projectId: string): {
  ask: (job: Writing['job'], mode: ComposerMode) => void;
  element: ReactElement;
  busy: boolean;
  send: (action: FactoryRemoteAction) => Promise<FactoryActionAnswer | null>;
} {
  const { busy, send } = useFactorySend(projectId);
  const [writing, setWriting] = useState<Writing | null>(null);
  const composer = composerOf(writing?.mode ?? 'answer');
  const element = (
    <TextPrompt
      visible={writing !== null}
      title={composer.title}
      message={composer.message}
      confirm={composer.confirm}
      destructive={composer.destructive}
      canSubmit={hasWords}
      onClose={() => setWriting(null)}
      onSubmit={(text) => { if (writing) void send(wordsRequest(writing.job, writing.mode, text)); }}
    />
  );
  return { ask: (job, mode) => setWriting({ job, mode }), element, busy, send };
}
