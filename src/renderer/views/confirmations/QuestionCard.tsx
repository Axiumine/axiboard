// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A question that waits for the user's yes or no. Nothing here takes the
// focus, so that no key pressed for something else is a yes, and Allow waits a
// moment after the cards move, and for the end of a long one. The words are the
// main process's, and so is whether a spoken yes counts.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { MouseEvent, ReactElement } from 'react';
import { originOf } from '../../../../shared/src/session-origin';
import type { Confirmation } from '../../../common/ipc/confirmations-api';
import { optionalApi } from '../../state/optional-api';
import { useIpcEvent } from '../../state/useIpcEvent';
import { useByHand } from '../listening/use-listening';
import { useInSight, useTimeLeft, useUnread } from './answer-guards';

/** The open questions, as main says them; its first answer is old once a change was heard. */
export function useConfirmations(): Confirmation[] {
  const [open, setOpen] = useState<Confirmation[]>([]);
  const heard = useRef(false);
  useIpcEvent(optionalApi()?.onConfirmationsChanged, (next) => {
    heard.current = true;
    setOpen(next);
  });
  useEffect(() => {
    void optionalApi()
      ?.getConfirmations?.()
      .then((first) => {
        if (!heard.current && first.length) setOpen(first);
      });
  }, []);
  return open;
}

function Answers({ id, held }: Readonly<{ id: string; held: boolean }>): ReactElement {
  const answer =
    (yes: boolean) =>
    (event: MouseEvent): void => {
      // The second press of a double click may land on the question that slid under it.
      if (event.detail < 2) void window.api.answerConfirmation(id, yes);
    };
  return (
    <>
      <button key="no" type="button" className="ws-btn ws-btn--sm" onClick={answer(false)}>
        Don&apos;t allow
      </button>
      <button key="yes" type="button" className="ws-btn ws-btn--sm ws-btn--primary" disabled={held} onClick={answer(true)}>
        Allow
      </button>
    </>
  );
}

/** A time shorter than this is told in seconds. */
const SHORT_MS = 90_000;

export const isOfVoice = ({ sessionId }: Confirmation): boolean => originOf(sessionId) === 'voice';

/** Until when it waits and, for a question that says how it is answered, whether a spoken yes counts. */
function Note({ question }: Readonly<{ question: Confirmation }>): ReactElement {
  const { expiresAt, answers } = question;
  const left = useTimeLeft(expiresAt);
  const until = left < SHORT_MS ? `in ${Math.ceil(left / 1000)} s` : `by ${new Date(expiresAt).toLocaleTimeString()} (${Math.floor(left / 60_000)} min left)`;
  const byHand = useByHand('yes or no');
  const bySpeaking = answers === 'voice-or-click' ? `${byHand}.` : 'Only a click answers this one.';
  return (
    <>
      {/* A timer is not read out at every change, as the rest of the stack is. */}
      <span key="until" role="timer">{`No answer ${until} counts as a no.`}</span>
      {answers ? <span key="how">{` ${bySpeaking}`}</span> : null}
    </>
  );
}

type CardProps = Readonly<{ question: Confirmation; full: boolean; settled: boolean; onShow?: () => void }>;

/** Says that a question is in sight, where a spoken yes may answer it. */
function useQuestionInSight({ id, answers }: Confirmation): ((isInSight: boolean) => void) | null {
  return useMemo(
    () =>
      answers === 'voice-or-click'
        ? (isInSight) => {
            void optionalApi()?.confirmationInSight?.(id, isInSight);
          }
        : null,
    [id, answers],
  );
}

export function QuestionCard({ question, full, settled, onShow }: CardProps): ReactElement {
  const card = useRef<HTMLElement>(null);
  const box = useRef<HTMLDListElement>(null);
  const { unread, look, read } = useUnread(box, full);
  useInSight(card, { read, say: useQuestionInSight(question) });
  return (
    <section className="confirm-card" ref={card} aria-label={`Question from ${question.from}`}>
      <div className="confirm-from">{question.from} asks</div>
      <h3 className="confirm-title">{question.title}</h3>
      {full ? (
        <>
          <dl className="confirm-details" ref={box} onScroll={look}>
            {question.details.map((detail, index) => (
              // The details of a question never change, and their labels may repeat.
              <div key={index}>
                <dt>{detail.label}</dt>
                <dd>{detail.value}</dd>
              </div>
            ))}
          </dl>
          <div className="confirm-note">{unread ? 'There is more below: scroll to the end to allow.' : <Note question={question} />}</div>
        </>
      ) : null}
      <div className="confirm-actions">
        {full ? (
          <Answers id={question.id} held={!settled || unread} />
        ) : (
          <button key="show" type="button" className="ws-btn ws-btn--sm" onClick={onShow}>
            Show
          </button>
        )}
      </div>
    </section>
  );
}
