// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The board: a task that is thought through before anything is done, and its
// plan. Every step and every button is the app's own, drawn from the typed plan
// of the main process; the words of whoever thought of it are only text, and a
// free explanation is in a part of its own where nothing acts (Explained.tsx).
// Its text scrolls inside it, so that all of it can be in sight at once for the
// yes, which waits until its end was read.
import { useEffect, useMemo, useRef } from 'react';
import type { ReactElement } from 'react';
import type { VoiceBoard, VoicePlan } from '../../../../common/ipc/voice-plan-api';
import { useInSight, useSettled, useUnread } from '../../confirmations/answer-guards';
import { Explained } from './Explained';
import { Footer } from './Footer';
import { Steps } from './Steps';
import { Thinking } from './Thinking';
import { ThoughtBy } from './ThoughtBy';
import { useDoing, type Doing } from './useBoard';

const LISTS = [
  ['risks', 'What may go wrong'],
  ['touches', 'What it changes'],
  ['alternatives', 'Other ways'],
  ['questions', 'What only you can say'],
] as const;

/** What the plan says besides its steps; what the text before did not say is marked. */
function Lists({ plan }: Readonly<{ plan: VoicePlan }>): ReactElement[] {
  return LISTS.filter(([name]) => plan[name].length).map(([name, title]) => (
    <section key={name} className="voice-plan-list" aria-label={title}>
      <h4 className="voice-heading">{title}</h4>
      <ul>
        {plan[name].map((sentence, index) => (
          // A plan never changes: another text is another plan.
          <li key={index}>
            {sentence}
            {plan.added.includes(sentence) ? <span className="voice-tag voice-tag--new">New</span> : null}
          </li>
        ))}
      </ul>
    </section>
  ));
}

/** The plan, whole. `key` is its text: another one is read from its beginning. */
function Plan({ board, plan, doing }: Readonly<{ board: VoiceBoard; plan: VoicePlan; doing: Doing }>): ReactElement {
  const card = useRef<HTMLElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const { unread, look, read } = useUnread(box, true);
  const { id, revision, hash, state } = plan;
  const settled = useSettled(hash);
  const say = useMemo(
    () =>
      state === 'proposed'
        ? (isInSight: boolean) => {
            void window.api.voicePlanInSight({ id, revision, hash }, isInSight);
          }
        : null,
    [id, revision, hash, state],
  );
  useInSight(card, { read, say });
  // At work, the step it is at is brought in sight: the user has read the plan.
  const at = state === 'approved' ? plan.steps.find((step) => step.state === 'running' || step.isYours)?.id : undefined;
  useEffect(() => {
    if (at) box.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'start' });
  }, [at]);
  return (
    <section className={`voice-plan voice-plan--${state}`} ref={card} aria-label="Plan">
      <div className="voice-plan-text" ref={box} onScroll={look} tabIndex={-1}>
        <h3 className="voice-plan-goal">
          {plan.goal}
          {plan.added.includes(plan.goal) ? <span className="voice-tag voice-tag--new">New</span> : null}
        </h3>
        <ThoughtBy board={board} act={doing.act} />
        <Steps plan={plan} act={doing.act} />
        <Lists plan={plan} />
        {board.explanation ? <Explained explanation={board.explanation} /> : null}
      </div>
      <Footer plan={plan} held={!settled || unread} unread={unread} isRewriting={board.thinking !== null && board.thinking.at !== 'explanation'} canRedo={board.request !== '' && board.by !== null} by={board.by?.provider ?? ''} doing={doing} />
    </section>
  );
}

export function Board({ board }: Readonly<{ board: VoiceBoard }>): ReactElement {
  const { plan, thinking, problem } = board;
  const doing = useDoing(`${plan?.hash} ${plan?.state} ${thinking?.since}`);
  return (
    <div className={`voice-board${plan ? ' voice-board--plan' : ''}`}>
      {thinking ? <Thinking thinking={thinking} act={doing.act} /> : null}
      {problem ? (
        <div className="voice-problem" role="alert">
          <p>{problem}</p>
          <div className="voice-buttons">
            <button
              type="button"
              className="ws-btn ws-btn--sm"
              onClick={() => {
                doing.act({ act: 'think-again' });
              }}
            >
              Try again
            </button>
            {plan
              ? null
              : board.others.map(({ provider, label }) => (
                  <button
                    key={provider}
                    type="button"
                    className="ws-btn ws-btn--sm"
                    title="The task leaves this computer"
                    onClick={() => {
                      doing.act({ act: 'think-with', provider });
                    }}
                  >{`Ask ${label}`}</button>
                ))}
          </div>
        </div>
      ) : null}
      {plan ? <Plan key={plan.hash} board={board} plan={plan} doing={doing} /> : null}
      {doing.refusal ? (
        <p className="voice-refusal" role="alert">
          {doing.refusal}
        </p>
      ) : null}
    </div>
  );
}
