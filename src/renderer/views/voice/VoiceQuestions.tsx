// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The questions of the voice, each with all it is about.
import type { ReactElement } from 'react';
import { useSettled } from '../confirmations/answer-guards';
import { isOfVoice, QuestionCard, useConfirmations } from '../confirmations/QuestionCard';

/** Their place is there with none too: a screen reader reads only what comes into one that was there before. */
export function VoiceQuestions(): ReactElement {
  const own = useConfirmations().filter(isOfVoice);
  const settled = useSettled(own.map(({ id }) => id).join());
  return (
    <div className="voice-questions" aria-live="polite">
      {own.map((question) => (
        <QuestionCard key={question.id} question={question} full settled={settled} />
      ))}
    </div>
  );
}
