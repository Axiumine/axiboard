// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The questions of sessions that wait for the user's yes or no, in a corner of
// the window, over whatever is in sight. The one of the session in front says
// all it is about; another one says who asks, and Show leads there. Nothing
// here takes the focus, so that no key pressed for something else is a yes.
// The words are the main process's.
import { useEffect, useRef, useState } from 'react';
import type { MouseEvent, ReactElement } from 'react';
import type { Confirmation } from '../../../common/ipc/confirmations-api';
import { openInApp } from '../../app/shell/open-in-app';
import { appValue, openSessions } from '../../app/shell/state';
import { projectWindow, sessionWindow } from '../../app/shell/window-mode';
import { optionalApi } from '../../state/optional-api';
import { useIpcEvent } from '../../state/useIpcEvent';
import { useValue } from '../../state/useStore';

/** The open questions, as main says them; its first answer is old once a change was heard. */
function useConfirmations(): Confirmation[] {
  const [open, setOpen] = useState<Confirmation[]>([]);
  const heard = useRef(false);
  useIpcEvent(optionalApi()?.onConfirmationsChanged, (next) => {
    heard.current = true;
    setOpen(next);
  });
  useEffect(() => {
    void optionalApi()?.getConfirmations?.().then((first) => { if (!heard.current) setOpen(first); });
  }, []);
  return open;
}

function Answers({ id }: Readonly<{ id: string }>): ReactElement {
  const answer = (yes: boolean) => (event: MouseEvent): void => {
    // The second press of a double click may land on the question that slid under it.
    if (event.detail < 2) void window.api.answerConfirmation(id, yes);
  };
  return (
    <>
      <button key="no" type="button" className="ws-btn ws-btn--sm" onClick={answer(false)}>Don&apos;t allow</button>
      <button key="yes" type="button" className="ws-btn ws-btn--sm ws-btn--primary" onClick={answer(true)}>Allow</button>
    </>
  );
}

function Card({ question, full, onShow }: Readonly<{ question: Confirmation; full: boolean; onShow: () => void }>): ReactElement {
  return (
    <section className="confirm-card" aria-label={`Question from ${question.from}`}>
      <div className="confirm-from">{question.from} asks</div>
      <h3 className="confirm-title">{question.title}</h3>
      {full ? (
        <>
          <dl className="confirm-details">
            {question.details.map((detail, index) => (
              // The details of a question never change, and their labels may repeat.
              <div key={index}>
                <dt>{detail.label}</dt>
                <dd>{detail.value}</dd>
              </div>
            ))}
          </dl>
          <div className="confirm-note">No answer by {new Date(question.expiresAt).toLocaleTimeString()} counts as a no.</div>
        </>
      ) : null}
      <div className="confirm-actions">
        {full ? <Answers id={question.id} /> : <button key="show" type="button" className="ws-btn ws-btn--sm" onClick={onShow}>Show</button>}
      </div>
    </section>
  );
}

/** A project's or a session's window shows the questions of the sessions it has. */
export function ConfirmationCards(): ReactElement | null {
  const open = useConfirmations();
  const front = useValue(appValue('activeSessionId'));
  const [shown, setShown] = useState<ReadonlySet<string>>(new Set());
  const own = projectWindow() || sessionWindow() ? open.filter(question => openSessions.has(question.sessionId)) : open;
  if (!own.length) return null;
  const show = ({ id, sessionId }: Confirmation): void => {
    setShown(new Set([...shown, id]));
    openInApp({ kind: 'session', sessionId });
  };
  return (
    <div className="confirm-stack" aria-live="polite">
      {own.map(question => (
        <Card key={question.id} question={question} full={question.sessionId === front || shown.has(question.id)} onShow={() => { show(question); }} />
      ))}
    </div>
  );
}
