// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Ask the factory: a question in plain words, its answer, and the one action it may propose, which runs only after
// the user confirms it.
import type { ReactElement } from 'react';
import type { FactoryAskReply } from '../../../common/ipc/factory-api';
import { confirmOnTarget } from '../../ui/overlay-target';
import { factoryApi } from './api';
import { Markdown } from './Markdown';
import { useTabState } from './tab-state';
import { useFactoryRequest } from './use-request';

/** The question of the confirmation: what the action does, as the engine wrote it from the action itself (not the model's words). */
const confirmation = (description: string): string => `${description}\n\nRun it?`;

/** The answer, and its proposal as a button: nothing runs until the user clicks it and confirms what it does. */
function Answer({ projectId, answer, onDone }: Readonly<{ projectId: string; answer: FactoryAskReply; onDone: () => void }>): ReactElement {
  const { error, busy, run } = useFactoryRequest();
  const { proposal } = answer;
  const doIt = async (): Promise<void> => {
    if (proposal === null || !confirmOnTarget(confirmation(proposal.description))) return;
    if (await run(() => factoryApi().factoryAction(projectId, proposal.action))) onDone();
  };
  return (
    <div className="fx-ask-answer">
      <Markdown text={answer.answer} className="fx-file-markdown fx-ask-text" />
      {proposal === null ? null : (
        <button
          type="button"
          className="fx-btn fx-btn-primary"
          disabled={busy}
          onClick={() => {
            void doIt();
          }}
        >{`Do it: ${proposal.label}`}</button>
      )}
      {error === null ? null : (
        <div className="fx-error" role="alert">
          {error}
        </div>
      )}
    </div>
  );
}

export function AskFactory({ projectId }: Readonly<{ projectId: string }>): ReactElement {
  const [text, setText] = useTabState(projectId, 'ask:text', '');
  const [answer, setAnswer] = useTabState<FactoryAskReply | null>(projectId, 'ask:answer', null);
  const { error, busy, run } = useFactoryRequest();
  const send = async (): Promise<void> => {
    const question = text.trim();
    if (question === '' || busy) return;
    setAnswer(null);
    await run(async () => {
      const reply = await factoryApi().askFactory(projectId, question);
      if (!('error' in reply)) setAnswer(reply);
      return reply;
    });
  };
  return (
    <section className="fx-ask" aria-label="Ask the factory">
      <input
        className="settings-input fx-ask-input"
        type="text"
        aria-label="Ask the factory"
        placeholder="Ask the factory..."
        value={text}
        disabled={busy}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            void send();
          }
        }}
      />
      {error === null ? null : (
        <div className="fx-error" role="alert">
          {error}
        </div>
      )}
      {answer === null ? null : <Answer key={answer.answer} projectId={projectId} answer={answer} onDone={() => setAnswer({ ...answer, proposal: null })} />}
    </section>
  );
}
