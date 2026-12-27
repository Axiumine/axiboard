// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Review the sessions": starts the session that reads the past ones and proposes todos, then shows it as the app shows a session
// that was started; when it cannot start, the reason is said here, beside the button. "Schedule..." makes it a scheduled task.
import { useState } from 'react';
import type { ReactElement } from 'react';
import type { PProject } from '../projects/types';
import { NOT_HERE, activityApi, answerError, errorText, isAnswer } from './api';
import { openStartedSession, scheduleReview } from './openers';

export function ReviewButton({ project }: Readonly<{ project: PProject }>): ReactElement {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const start = async (): Promise<void> => {
    const api = activityApi();
    setBusy(true);
    setError(null);
    try {
      if (typeof api?.reviewActivity !== 'function') {
        setError(NOT_HERE);
      } else {
        const answer = await api.reviewActivity(project.id);
        if (isAnswer(answer)) openStartedSession(answer.sessionId);
        else setError(answerError(answer));
      }
    } catch (cause) {
      setError(errorText(cause));
    }
    setBusy(false);
  };
  return (
    <>
      <button
        type="button"
        className="ws-ghost ws-ghost--accent ac-review"
        disabled={busy}
        title="Starts a session that reads the past ones and proposes, as todos, what would make the next ones work better"
        onClick={() => {
          void start();
        }}
      >
        {busy ? 'Starting...' : 'Review the sessions'}
      </button>
      <button type="button" className="ws-ghost ac-schedule" title="Make the review a scheduled task, such as every Monday" onClick={() => scheduleReview(project)}>
        Schedule...
      </button>
      {error === null ? null : (
        <span className="ac-error ac-review-error" role="alert">
          {error}
        </span>
      )}
    </>
  );
}
