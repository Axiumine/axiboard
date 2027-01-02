// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The box over any page where a question of Axiboard's is read and answered. It is opened by hand alone, by its command
// or a click on its card, and then has the keyboard to itself: no key meant for a program answers anything.
import { useTerminalDimensions } from '@opentui/react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { DialogBox } from '../../ui/dialog-box';
import type { KeyBinding } from '../../ui/contract';
import { useKeys, useLoaded } from '../../ui/hooks';
import { Message } from '../../ui/state';
import { QuestionDetails, useAllowing, useAnswer } from './question-details';

/** The questions that wait, and the one shown. */
function useQuestions(at: number) {
  const loaded = useLoaded('answer-box', (link) => link.request('get-confirmations'), ['confirmations-changed']);
  const list = loaded.data ?? [];
  const question = list[at % Math.max(1, list.length)];
  return { loaded, list, question, id: question?.id ?? '' };
}

/** One answer for each time the box is open: until it closes the next question may already stand there. */
function useGive(id: string, close: () => void): (yes: boolean) => void {
  // Answered here, it closes: the card tells of the next one, and no second key answers it.
  const answer = useAnswer(close);
  const sent = useRef(false);
  return (yes) => {
    if (sent.current) return;
    sent.current = true;
    void answer(id, yes);
  };
}

function answerKeys({ may, whenRead, prepared }: ReturnType<typeof useAllowing>, give: (yes: boolean) => void): KeyBinding[] {
  const no: KeyBinding = { key: 'n', label: "don't allow", run: () => give(false) };
  return may ? [no, { key: 'y', label: 'allow', run: () => whenRead(() => prepared.prepare('Allow it?', () => give(true))) }] : [no];
}

export function AnswerBox({ close }: Readonly<{ close: () => void }>): ReactNode {
  const screen = useTerminalDimensions();
  const [at, setAt] = useState(0);
  const { loaded, list, question, id } = useQuestions(at);
  const allowing = useAllowing(id, true);
  // Answered elsewhere, or out of time: there is nothing left to answer.
  const empty = loaded.data?.length === 0;
  useEffect(() => {
    if (empty) close();
  }, [empty, close]);
  const give = useGive(id, close);
  const keys: KeyBinding[] = [{ key: 'escape', label: 'later', run: close }];
  if (list.length > 1) keys.push({ key: 'tab', label: 'next question', run: () => setAt(at + 1) });
  if (question) keys.push(...answerKeys(allowing, give));
  useKeys(true, keys);
  const count = list.length > 1 ? ` (1 of ${list.length})` : '';
  return (
    <DialogBox title={question ? `${question.from} asks${count}` : 'Axiboard asks'} height={screen.height - 2}>
      {question ? <QuestionDetails question={question} allowing={allowing} focused /> : <Message text={loaded.error ? `Error: ${loaded.error}` : 'Loading…'} />}
    </DialogBox>
  );
}
