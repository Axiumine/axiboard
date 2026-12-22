// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The questions the agents still wait on, from every project, above the center's
// list: Answer leads to the session and sends nothing, Dismiss takes one out of
// here. Read again every few seconds while the center is open, never while it is
// closed or out of sight, and not at all with Settings › Features turning it off.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import type { OpenQuestion } from '../../../common/ipc/notifications-api';
import { fieldsIn } from '../../../common/unknown-values';
import { optionalApi } from '../../state/optional-api';
import { useIpcEvent } from '../../state/useIpcEvent';
import { formatDate } from '../../ui/utils';

const POLL_MS = 5000;
const GONE = 'Its session is not in Axiboard any more.';

const turnedOn = (settings: unknown): boolean => fieldsIn(settings).showOpenQuestions !== false;

/** "Open questions" (on unless turned off). Off until the setting is read, so that nothing is asked for before. */
function useSwitch(): boolean {
  const [on, setOn] = useState(false);
  useIpcEvent(optionalApi()?.onGlobalSettingsChanged, ({ settings }) => setOn(turnedOn(settings)));
  useEffect(() => {
    void optionalApi()?.getSetting?.('global').then((saved) => setOn(turnedOn(saved)), () => setOn(true));
  }, []);
  return on;
}

/** The questions as main last gave them, read again every few seconds while `node` is in sight. */
function useQuestions(node: { current: HTMLElement | null }): { items: readonly OpenQuestion[]; read: () => Promise<void> } {
  const [items, setItems] = useState<readonly OpenQuestion[]>([]);
  const reading = useRef(false);
  const read = useCallback(async (): Promise<void> => {
    if (reading.current) return;
    reading.current = true;
    try {
      setItems(await optionalApi()?.getOpenQuestions?.() ?? []);
    } catch {
      // What is in sight stays; the next round reads again.
    } finally {
      reading.current = false;
    }
  }, []);
  useEffect(() => {
    void read();
    // The node's own document: with the sidebar in its own window the bubble is there, and this runs in the main one.
    const timer = setInterval(() => { if (!node.current?.ownerDocument.hidden) void read(); }, POLL_MS);
    return () => { clearInterval(timer); };
  }, [node, read]);
  return { items, read };
}

interface RowProps {
  question: OpenQuestion;
  onAnswer: (question: OpenQuestion) => void;
  onDismiss: (question: OpenQuestion) => void;
}

function Row({ question, onAnswer, onDismiss }: Readonly<RowProps>): ReactElement {
  const asked = new Date(question.at);
  return (
    <li className="notif-question">
      <span className="notif-words">
        <span className="notif-line">
          <span className="notif-title">{question.session}</span>
          <time className="notif-time" dateTime={asked.toISOString()} title={asked.toLocaleString()}>{formatDate(asked)}</time>
        </span>
        {question.project ? <span className="notif-about">{question.project}</span> : null}
        <span className="notif-body">{question.text}</span>
        {question.more ? <span className="notif-about">+ {question.more} more</span> : null}
      </span>
      <span className="notif-question-actions">
        <button type="button" className="notif-all-btn" aria-label={`Answer: ${question.session}`} onClick={() => { onAnswer(question); }}>Answer</button>
        <button type="button" className="notif-all-btn" aria-label={`Dismiss: ${question.session}`} onClick={() => { onDismiss(question); }}>Dismiss</button>
      </span>
    </li>
  );
}

function Questions({ onOpened }: Readonly<{ onOpened: () => void }>): ReactElement {
  const node = useRef<HTMLElement>(null);
  const { items, read } = useQuestions(node);
  const [problem, setProblem] = useState('');
  const answer = async ({ sessionId }: OpenQuestion): Promise<void> => {
    const opened = (await window.api.openQuestionSession(sessionId)).opened;
    setProblem(opened ? '' : GONE);
    if (opened) onOpened();
    else await read();
  };
  const dismiss = async ({ callId }: OpenQuestion): Promise<void> => {
    await window.api.dismissOpenQuestion(callId);
    await read();
  };
  return (
    <section ref={node} className="notif-questions" aria-label="Open questions" hidden={!items.length && !problem}>
      <h4 className="notif-questions-heading">Open questions</h4>
      {problem ? <p className="notif-problem" role="alert">{problem}</p> : null}
      <ul className="notif-list">
        {items.map((question) => (
          <Row key={`${question.sessionId} ${question.callId}`} question={question} onAnswer={(one) => { void answer(one); }} onDismiss={(one) => { void dismiss(one); }} />
        ))}
      </ul>
    </section>
  );
}

/** `onOpened` runs once Answer has opened a session. */
export function OpenQuestions({ onOpened }: Readonly<{ onOpened: () => void }>): ReactElement | null {
  return useSwitch() ? <Questions onOpened={onOpened} /> : null;
}
