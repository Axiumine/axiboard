// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What could go better: the signals, counted from the actions with no model (a press on one shows its actions in the search), and
// the reviews of the harness with the todos each one proposed.
import type { ReactElement } from 'react';
import { signalText, times } from '../../../../shared/src/activity-text';
import type { ActivityReview, ActivitySignal } from '../../../../shared/src/activity-types';
import { formatWhen } from './format';
import { openConversation } from './openers';

export function SignalsSection({ signals, onPick }: Readonly<{ signals: readonly ActivitySignal[]; onPick: (signal: ActivitySignal) => void }>): ReactElement {
  return (
    <section className="ac-section" id="ac-signals">
      <h3 className="ac-h">Signals</h3>
      <p className="ac-hint">Counted from the actions, not judged: a command that fails may be a test that was meant to. A press shows the actions below.</p>
      {signals.length === 0 ? (
        <div className="ac-note">None: nothing comes back often enough yet.</div>
      ) : (
        <ul className="ac-card ac-signal-list">
          {signals.map((signal) => {
            const { subject, detail } = signalText(signal);
            return (
              <li key={`${signal.kind}:${signal.subject}`}>
                <button type="button" className="ac-signal" onClick={() => onPick(signal)}>
                  <span className="ac-signal-subject" title={subject}>
                    {subject}
                  </span>
                  <span className="ac-signal-detail">{detail}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

export function ReviewsSection({ reviews }: Readonly<{ reviews: readonly ActivityReview[] }>): ReactElement {
  return (
    <section className="ac-section" id="ac-reviews">
      <h3 className="ac-h">Reviews of the harness</h3>
      {reviews.length === 0 ? (
        <div className="ac-note">None yet. "Review the sessions" starts one.</div>
      ) : (
        <ul className="ac-card ac-review-list">
          {reviews.map((review) => (
            <li key={review.id} className="ac-review-item">
              <div className="ac-review-head">
                <b>{formatWhen(review.at)}</b>
                <span className="ac-muted">{times(review.sessions, 'session')} read</span>
                <span className="ws-flex"></span>
                <button type="button" className="ws-ghost ws-ghost--sm" onClick={() => openConversation(review.sessionId, `Review of ${formatWhen(review.at)}`)}>
                  Open the conversation
                </button>
              </div>
              {review.todos.length === 0 ? (
                <div className="ac-muted">It proposed no todo.</div>
              ) : (
                <ul className="ac-todos">
                  {review.todos.map((todo) => (
                    <li key={todo.id} className={todo.done ? 'is-done' : ''}>
                      <span className="ac-todo-mark" role="img" aria-label={todo.done ? 'Done' : 'Open'}>
                        {todo.done ? '\u2713' : '\u25cb'}
                      </span>
                      {todo.text}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
