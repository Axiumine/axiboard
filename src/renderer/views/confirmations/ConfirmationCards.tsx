// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The questions of sessions that wait for the user's yes or no, in a corner of
// the window, over whatever is in sight. The one of the session in front says
// all it is about, and so does one of an app outside Axiboard or of the voice;
// another one says who asks, and Show leads there. While the voice's panel is on
// screen its questions are in it, and not here. Nothing here takes the focus,
// so that no key pressed for something else is a yes, and Allow waits a moment
// after the cards move, and for the end of a long one. The words are the main
// process's, and so is whether a spoken yes counts.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { MouseEvent, ReactElement } from 'react';
import { originOf } from '../../../../shared/src/session-origin';
import type { Confirmation } from '../../../common/ipc/confirmations-api';
import { openInApp } from '../../app/shell/open-in-app';
import { appValue, openSessions } from '../../app/shell/state';
import { projectWindow, sessionWindow } from '../../app/shell/window-mode';
import { optionalApi } from '../../state/optional-api';
import { useIpcEvent } from '../../state/useIpcEvent';
import { useValue } from '../../state/useStore';
import { isVoicePanelOpen } from '../voice/open-state';
import { useInSight, useSettled, useTimeLeft, useUnread } from './answer-guards';

/** The open questions, as main says them; its first answer is old once a change was heard. */
function useConfirmations(): Confirmation[] {
  const [open, setOpen] = useState<Confirmation[]>([]);
  const heard = useRef(false);
  useIpcEvent(optionalApi()?.onConfirmationsChanged, (next) => {
    heard.current = true;
    setOpen(next);
  });
  useEffect(() => {
    void optionalApi()?.getConfirmations?.().then((first) => { if (!heard.current && first.length) setOpen(first); });
  }, []);
  return open;
}

function Answers({ id, held }: Readonly<{ id: string; held: boolean }>): ReactElement {
  const answer = (yes: boolean) => (event: MouseEvent): void => {
    // The second press of a double click may land on the question that slid under it.
    if (event.detail < 2) void window.api.answerConfirmation(id, yes);
  };
  return (
    <>
      <button key="no" type="button" className="ws-btn ws-btn--sm" onClick={answer(false)}>Don&apos;t allow</button>
      <button key="yes" type="button" className="ws-btn ws-btn--sm ws-btn--primary" disabled={held} onClick={answer(true)}>Allow</button>
    </>
  );
}

/** A time shorter than this is told in seconds. */
const SHORT_MS = 90_000;

const isOfVoice = ({ sessionId }: Confirmation): boolean => originOf(sessionId) === 'voice';

/** Until when it waits and, for a question that says how it is answered, whether a spoken yes counts. */
function Note({ question }: Readonly<{ question: Confirmation }>): ReactElement {
  const { expiresAt, answers } = question;
  const left = useTimeLeft(expiresAt);
  const until = left < SHORT_MS ? `in ${Math.ceil(left / 1000)} s` : `by ${new Date(expiresAt).toLocaleTimeString()} (${Math.floor(left / 60_000)} min left)`;
  const bySpeaking = answers === 'voice-or-click' ? 'Say yes or no, or click.' : 'Only a click answers this one.';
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
  return useMemo(() => (answers === 'voice-or-click' ? (isInSight) => { void optionalApi()?.confirmationInSight?.(id, isInSight); } : null), [id, answers]);
}

function Card({ question, full, settled, onShow }: CardProps): ReactElement {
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
          <div className="confirm-note">
            {unread ? 'There is more below: scroll to the end to allow.' : <Note question={question} />}
          </div>
        </>
      ) : null}
      <div className="confirm-actions">
        {full
          ? <Answers id={question.id} held={!settled || unread} />
          : <button key="show" type="button" className="ws-btn ws-btn--sm" onClick={onShow}>Show</button>}
      </div>
    </section>
  );
}

/** The questions of the voice alone, each with all it is about: for its panel. Their place is there with none too: a screen reader reads only what comes into one that was there before. */
export function VoiceQuestions(): ReactElement {
  const own = useConfirmations().filter(isOfVoice);
  const settled = useSettled(own.map(({ id }) => id).join());
  return (
    <div className="voice-questions" aria-live="polite">
      {own.map(question => <Card key={question.id} question={question} full settled={settled} />)}
    </div>
  );
}

/** The voice's first: under a full stack it would not be in sight, and it waits the shortest. */
const voiceFirst = (open: Confirmation[]): Confirmation[] => [...open.filter(isOfVoice), ...open.filter(question => !isOfVoice(question))];

const hasOwnSessions = (): boolean => !!projectWindow() || !!sessionWindow();

/** A project's or a session's window shows the questions of the sessions it has, and those of the voice, which is in every window. With none, their place is still there, to be read when one comes. */
export function ConfirmationCards(): ReactElement {
  const open = useConfirmations();
  const front = useValue(appValue('activeSessionId'));
  const [shown, setShown] = useState<ReadonlySet<string>>(new Set());
  const isInPanel = useValue(isVoicePanelOpen);
  const here = open.filter(question => (isOfVoice(question) ? !isInPanel : !hasOwnSessions() || openSessions.has(question.sessionId)));
  const own = voiceFirst(here);
  // An app outside Axiboard has no session to show: its question says it all at once.
  const isFull = ({ id, sessionId, client }: Confirmation): boolean => client !== undefined || sessionId === front || shown.has(id);
  const settled = useSettled(own.map(question => `${question.id}:${String(isFull(question))}`).join());
  const show = ({ id, sessionId }: Confirmation): void => {
    setShown(new Set([...shown, id]));
    openInApp({ kind: 'session', sessionId });
  };
  return (
    <div className="confirm-stack" aria-live="polite">
      {own.map(question => (
        <Card key={question.id} question={question} full={isFull(question)} settled={settled} onShow={() => { show(question); }} />
      ))}
    </div>
  );
}
