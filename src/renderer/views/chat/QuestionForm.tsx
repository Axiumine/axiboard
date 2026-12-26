// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The questions of a card while they wait: an option is picked with a click, or
// an answer is written, and Submit types them all into the CLI's own prompt.
import { useState } from 'react';
import { NO_ANSWER, answerKeys, isAnswered, pickOption, writeAnswer } from '../../../../shared/src/chat/answer-keys';
import type { Answer, Question } from '../../../../shared/src/chat/questions';
import type { TypeAnswer } from './session-keys';

function Asking({ question, answer, disabled, onAnswer }: Readonly<{
  question: Question;
  answer: Answer;
  disabled: boolean;
  onAnswer: (answer: Answer) => void;
}>) {
  return (
    <div className="chat-question-item">
      {question.header ? <div className="chat-question-title">{question.header}</div> : null}
      <div className="chat-question-text">{question.text}</div>
      {question.multiSelect ? <div className="chat-question-hint">More than one can be chosen</div> : null}
      <div className="chat-question-options" role={question.multiSelect ? 'group' : 'radiogroup'} aria-label={question.text}>
        {question.options.map((option, index) => {
          const chosen = answer.chosen.includes(index);
          return (
            <button
              key={index}
              type="button"
              role={question.multiSelect ? 'checkbox' : 'radio'}
              aria-checked={chosen}
              disabled={disabled}
              className={'chat-question-option chat-question-pick' + (chosen ? ' chat-question-chosen' : '')}
              onClick={() => onAnswer(pickOption(question, answer, index))}
            >
              <span className="chat-question-number" aria-hidden>{index + 1}.</span>
              <span className="chat-question-choice">
                <span>{option.label}</span>
                {option.description ? <span className="chat-question-description">{option.description}</span> : null}
              </span>
            </button>
          );
        })}
      </div>
      <input
        type="text"
        className="chat-answer-field"
        placeholder="Or write your answer"
        aria-label={`Write your answer: ${question.text}`}
        value={answer.written}
        disabled={disabled}
        onChange={(event) => onAnswer(writeAnswer(question, answer, event.target.value))}
      />
    </div>
  );
}

export function QuestionForm({ questions, type, onOpenTerminal }: Readonly<{
  questions: Question[];
  type: TypeAnswer;
  onOpenTerminal: () => void;
}>) {
  const [asked, setAsked] = useState(() => questions.map((question) => ({ question, answer: NO_ANSWER })));
  const [sent, setSent] = useState(false);
  return (
    <form
      className="chat-question-form"
      onSubmit={(event) => {
        event.preventDefault();
        setSent(true);
        type(answerKeys(questions, asked.map(({ answer }) => answer)));
      }}
    >
      {asked.map(({ question, answer }, index) => (
        <Asking
          key={index}
          question={question}
          answer={answer}
          disabled={sent}
          onAnswer={(changed) => setAsked((all) => all.with(index, { question, answer: changed }))}
        />
      ))}
      <div className="chat-question-actions">
        <button type="submit" className="chat-btn chat-btn-primary" disabled={sent || !asked.every((one) => isAnswered(one.answer))}>{sent ? 'Sent' : 'Submit'}</button>
        <button type="button" className="chat-btn" onClick={onOpenTerminal}>Answer in terminal</button>
      </div>
    </form>
  );
}
