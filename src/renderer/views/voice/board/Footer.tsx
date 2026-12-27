// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the user can do with the whole plan now, always in sight under its text.
import { useEffect, useRef, useState } from 'react';
import type { ReactElement, ReactNode } from 'react';
import type { VoicePlan, VoicePlanMode } from '../../../../common/ipc/voice-plan-api';
import { useTimeLeft } from '../../confirmations/answer-guards';
import { useByHand } from '../../listening/use-listening';
import { once } from './once';
import type { Doing } from './useBoard';

interface FooterProps {
  plan: VoicePlan;
  /** The yes is not to be taken yet. */
  held: boolean;
  /** Its end was never in sight. */
  unread: boolean;
  /** Another text is being written. */
  isRewriting: boolean;
  /** The task can be thought through again, by whom did it. */
  canRedo: boolean;
  by: string;
  doing: Doing;
}

const usesScreen = ({ steps }: VoicePlan): boolean => steps.some(({ apps }) => apps.length > 0);

/** How it is approved, and until when. */
function How({ plan, unread }: Readonly<{ plan: VoicePlan; unread: boolean }>): ReactElement {
  const left = Math.ceil(useTimeLeft(plan.expiresAt) / 60_000);
  const byHand = useByHand('“do it”, “guide me” or “no”');
  if (unread) return <p className="confirm-note">There is more below: scroll to the end to approve.</p>;
  return (
    <p className="confirm-note">
      {plan.answers === 'click' ? 'A step may not come back: only a click approves this one.' : `${byHand}.`}
      {usesScreen(plan) && plan.whyNoScreen ? ` The steps that use the screen are yours. ${plan.whyNoScreen}` : ''}
      <span role="timer">{` It waits ${left} min more.`}</span>
    </p>
  );
}

function Approve({ plan, held, unread, isRewriting, doing, children }: Readonly<FooterProps & { children: ReactNode }>): ReactElement {
  const approve = (mode: VoicePlanMode) =>
    once(() => {
      doing.run(() => window.api.approveVoicePlan({ id: plan.id, revision: plan.revision, hash: plan.hash }, mode));
    });
  return (
    <>
      <How plan={plan} unread={unread} />
      <div className="voice-buttons">
        <button type="button" className="ws-btn ws-btn--sm ws-btn--primary" disabled={held || isRewriting} onClick={approve('do-it')}>
          Do it
        </button>
        <button type="button" className="ws-btn ws-btn--sm" disabled={held || isRewriting} onClick={approve('guide')}>
          Guide me
        </button>
        <button
          type="button"
          className="ws-btn ws-btn--sm"
          onClick={() => {
            doing.act({ act: 'stop' });
          }}
        >
          No
        </button>
        <button
          type="button"
          className="ws-btn ws-btn--sm"
          onClick={() => {
            doing.act({ act: 'explain-all' });
          }}
        >
          Explain
        </button>
        {children}
      </div>
    </>
  );
}

/** What the user wants otherwise, in their words. */
function ChangeField({ act, onSent }: Readonly<{ act: Doing['act']; onSent: () => void }>): ReactElement {
  const field = useRef<HTMLInputElement>(null);
  const [wanted, setWanted] = useState('');
  // It opens to be typed in.
  useEffect(() => {
    field.current?.focus();
  }, []);
  return (
    <form
      className="voice-change-plan"
      onSubmit={(event) => {
        event.preventDefault();
        act({ act: 'change', wanted });
        onSent();
      }}
    >
      <input
        ref={field}
        className="ws-input"
        aria-label="What to change in the plan"
        placeholder="What should be different?"
        value={wanted}
        onChange={(event) => {
          setWanted(event.target.value);
        }}
      />
      <button type="submit" className="ws-btn ws-btn--sm" disabled={!wanted.trim()}>
        Change it
      </button>
    </form>
  );
}

const AT_WORK: Partial<Record<VoicePlan['state'], readonly [name: string, act: 'pause' | 'resume' | 'stop'][]>> = {
  approved: [
    ['Pause', 'pause'],
    ['Stop', 'stop'],
  ],
  paused: [
    ['Go on', 'resume'],
    ['Stop', 'stop'],
  ],
};
const NOTES: Readonly<Record<string, string>> = {
  approved: 'Stop ends the plan. The sessions it started stay at work.',
  paused: 'It waits. The sessions that have started go on to their end, and nothing else begins.',
  done: 'The plan is done.',
  stopped: 'The plan was stopped. The sessions it started are as they were.',
  expired: 'Nobody answered for half an hour, so this plan can no longer be approved.',
};

/** One that is being carried out, or is over. */
function AfterYes({ plan: { state }, isRewriting, canRedo, by, doing: { act }, children }: Readonly<FooterProps & { children: ReactNode }>): ReactElement {
  return (
    <>
      <p className="confirm-note">{NOTES[state]}</p>
      <div className="voice-buttons">
        {AT_WORK[state]?.map(([name, what]) => (
          <button
            key={what}
            type="button"
            className="ws-btn ws-btn--sm"
            onClick={once(() => {
              act({ act: what });
            })}
          >
            {name}
          </button>
        ))}
        {state === 'paused' ? children : null}
        {state === 'expired' && canRedo && !isRewriting ? (
          <button
            type="button"
            className="ws-btn ws-btn--sm"
            onClick={() => {
              act({ act: 'think-with', provider: by });
            }}
          >
            Think it through again
          </button>
        ) : null}
      </div>
    </>
  );
}

export function Footer(props: Readonly<FooterProps>): ReactElement {
  const {
    plan: { state },
    isRewriting,
    doing: { act },
  } = props;
  const [isChanging, setChanging] = useState(false);
  const canChange = !isRewriting && (state === 'proposed' || state === 'paused');
  const change = (
    <button
      type="button"
      className="ws-btn ws-btn--sm"
      aria-expanded={isChanging}
      disabled={isRewriting}
      onClick={() => {
        setChanging((is) => !is);
      }}
    >
      Change…
    </button>
  );
  return (
    <div className="voice-plan-foot">
      {state === 'proposed' ? <Approve {...props}>{change}</Approve> : <AfterYes {...props}>{change}</AfterYes>}
      {isChanging && canChange ? (
        <ChangeField
          act={act}
          onSent={() => {
            setChanging(false);
          }}
        />
      ) : null}
    </div>
  );
}
