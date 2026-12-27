// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A question the agent asked the user: its options, numbered, and once it is
// answered the choice. While it waits it is answered in the card (QuestionForm), or
// in the CLI's own prompt, in the terminal: the only way where the card cannot type.
import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import type { ToolItem } from '../../../../shared/src/chat/chat-groups';
import { replyOf } from '../../../../shared/src/chat/questions';
import type { Answer, Question, Reply } from '../../../../shared/src/chat/questions';
import { fieldsIn } from '../../../common/unknown-values';
import { optionalApi } from '../../state/optional-api';
import { useIpcEvent } from '../../state/useIpcEvent';
import { QuestionForm } from './QuestionForm';
import { SessionKeysContext } from './session-keys';

/** `running`: the session's terminal is alive, so an open question can be answered there. */
type Cards = { running: boolean; openTerminal: () => void };

/** Null: questions are tool rows like the others (Settings › Features). */
export const QuestionCardsContext = createContext<Cards | null>(null);

const turnedOn = (settings: unknown): boolean => fieldsIn(settings).questionCards !== false;

/**
 * What the context holds, following "Show agent questions as cards" (on unless
 * turned off). Until the setting is read there are no cards, so that turned off
 * they never show for a moment.
 */
export function useQuestionCards(running: boolean, openTerminal: () => void): Cards | null {
  const [on, setOn] = useState(() => !optionalApi()?.getSetting);
  useIpcEvent(optionalApi()?.onGlobalSettingsChanged, ({ settings }) => setOn(turnedOn(settings)));
  useEffect(() => {
    void optionalApi()
      ?.getSetting?.('global')
      .then(
        (saved) => setOn(turnedOn(saved)),
        () => setOn(true),
      );
  }, []);
  return useMemo(() => (on ? { running, openTerminal } : null), [on, running, openTerminal]);
}

type Status = { label: string; tone: 'waiting' | 'answered' | 'closed' };

const ENDED: Record<Reply['state'], Status> = {
  answered: { label: 'Answered', tone: 'answered' },
  unanswered: { label: 'Not answered', tone: 'closed' },
  cancelled: { label: 'Cancelled', tone: 'closed' },
};

function statusOf(reply: Reply | null, waiting: boolean): Status | null {
  if (reply) return ENDED[reply.state];
  return waiting ? { label: 'Waiting for your answer', tone: 'waiting' } : null;
}

function Asked({ question, answer }: Readonly<{ question: Question; answer: Answer | undefined }>) {
  return (
    <div className="chat-question-item">
      {question.header ? <div className="chat-question-title">{question.header}</div> : null}
      <div className="chat-question-text">{question.text}</div>
      {question.multiSelect ? <div className="chat-question-hint">More than one can be chosen</div> : null}
      <ol className="chat-question-options">
        {question.options.map((option, index) => {
          const chosen = !!answer?.chosen.includes(index);
          return (
            <li key={index} className={'chat-question-option' + (chosen ? ' chat-question-chosen' : '')}>
              <span className="chat-question-number" aria-hidden>
                {index + 1}.
              </span>
              <span className="chat-question-choice">
                <span>{option.label}</span>
                {option.description ? <span className="chat-question-description">{option.description}</span> : null}
              </span>
              {chosen ? <span className="chat-question-mark">Chosen</span> : null}
            </li>
          );
        })}
      </ol>
      {answer?.written ? <div className="chat-question-written">Your answer: {answer.written}</div> : null}
    </div>
  );
}

export function QuestionCard({
  tool,
  questions,
  waiting,
  next,
  onOpenTerminal,
}: Readonly<{
  tool: ToolItem;
  questions: Question[];
  /** The question has no answer yet and the session can still take one. */
  waiting: boolean;
  /** It is the one the CLI's prompt shows: the card can answer it. */
  next: boolean;
  onOpenTerminal: () => void;
}>) {
  const reply = replyOf(tool, questions);
  const status = statusOf(reply, waiting);
  const keys = useContext(SessionKeysContext);
  const type = next ? keys : null;
  const open = status?.tone === 'waiting';
  return (
    <div className="chat-question">
      <div className="chat-question-head">
        <span className="chat-question-label">{questions.length > 1 ? 'Questions' : 'Question'}</span>
        {status ? <span className={'chat-question-status chat-question-' + status.tone}>{status.label}</span> : null}
      </div>
      {open && type ? <QuestionForm questions={questions} type={type} onOpenTerminal={onOpenTerminal} /> : questions.map((question, index) => <Asked key={index} question={question} answer={reply?.answers[index]} />)}
      {open && !type ? (
        <div className="chat-question-actions">
          <button type="button" className="chat-btn chat-btn-primary" onClick={onOpenTerminal}>
            Answer in terminal
          </button>
        </div>
      ) : null}
    </div>
  );
}
