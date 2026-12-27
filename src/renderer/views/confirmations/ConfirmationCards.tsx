// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The questions of sessions that wait for the user's yes or no, in a corner of
// the window, over whatever is in sight. The one of the session in front says
// all it is about, and so does one of an app outside Axiboard; another one says
// who asks, and Show leads there. Those of the voice are in its own window
// (views/voice), above every other.
import { useState } from 'react';
import type { ReactElement } from 'react';
import type { Confirmation } from '../../../common/ipc/confirmations-api';
import { openInApp } from '../../app/shell/open-in-app';
import { appValue, openSessions } from '../../app/shell/state';
import { projectWindow, sessionWindow } from '../../app/shell/window-mode';
import { useValue } from '../../state/useStore';
import { useSettled } from './answer-guards';
import { isOfVoice, QuestionCard, useConfirmations } from './QuestionCard';

const hasOwnSessions = (): boolean => !!projectWindow() || !!sessionWindow();

/** A project's or a session's window shows the questions of the sessions it has. With none, their place is still there, to be read when one comes. */
export function ConfirmationCards(): ReactElement {
  const open = useConfirmations();
  const front = useValue(appValue('activeSessionId'));
  const [shown, setShown] = useState<ReadonlySet<string>>(new Set());
  const own = open.filter((question) => !isOfVoice(question) && (!hasOwnSessions() || openSessions.has(question.sessionId)));
  // An app outside Axiboard has no session to show: its question says it all at once.
  const isFull = ({ id, sessionId, client }: Confirmation): boolean => client !== undefined || sessionId === front || shown.has(id);
  const settled = useSettled(own.map((question) => `${question.id}:${String(isFull(question))}`).join());
  const show = ({ id, sessionId }: Confirmation): void => {
    setShown(new Set([...shown, id]));
    openInApp({ kind: 'session', sessionId });
  };
  return (
    <div className="confirm-stack" aria-live="polite">
      {own.map((question) => (
        <QuestionCard
          key={question.id}
          question={question}
          full={isFull(question)}
          settled={settled}
          onShow={() => {
            show(question);
          }}
        />
      ))}
    </div>
  );
}
