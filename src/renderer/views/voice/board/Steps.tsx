// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The steps of a plan: what each one does, what it marks, the sessions it
// starts with all they start with, and how far it is.
import type { ReactElement } from 'react';
import type { VoicePlan, VoicePlanSession, VoicePlanStep, VoicePlanWhere } from '../../../../common/ipc/voice-plan-api';
import { once } from './once';
import type { Doing } from './useBoard';

/** The app's own words for what may not come back (src/main/manage/step-risk.ts). */
const MARKS: Readonly<Record<string, string>> = { deletes: 'Deletes', moves: 'Moves', overwrites: 'Overwrites', publishes: 'Sends or publishes', unsure: 'May change things' };
const STATES = { waiting: '', running: 'At work', done: 'Done', failed: 'Not done', stopped: 'Stopped' } as const;
const SESSION_STATES: Readonly<Record<string, string>> = { starting: 'Starting', working: 'At work', waiting: 'Waits for you', idle: 'Finished', exited: 'Ended', closed: 'Closed' };

function Session({ session: { details, sessionId, state }, act }: Readonly<{ session: VoicePlanSession; act: Doing['act'] }>): ReactElement {
  return (
    <li className="voice-session">
      {sessionId ? (
        <div className="voice-session-now">
          <span className={`voice-state voice-state--${state}`}>{SESSION_STATES[String(state)] ?? state}</span>
          <button type="button" className="ws-btn ws-btn--sm" onClick={() => { act({ act: 'open-session', sessionId }); }}>Open</button>
        </div>
      ) : null}
      <dl>
        {details.map(({ label, value }, index) => <div key={index}><dt>{label}</dt><dd>{value}</dd></div>)}
      </dl>
    </li>
  );
}

/** Who gets the picture, to be read before the click that is the yes to it. */
const whoGets = ({ goesTo }: VoicePlanWhere): string => (goesTo === null
  ? 'One picture of its window is looked at by the local model, and stays on this computer.'
  : `One picture of its window, with all it shows, goes to the model of ${goesTo}.`);

/** What the user can be shown on the window of the step's app: one look for each click. */
function Where({ plan: { id, revision, hash }, stepId, where, act }: Readonly<{ plan: VoicePlan; stepId: string; where: VoicePlanWhere; act: Doing['act'] }>): ReactElement {
  const { apps, goesTo, whyNot, looking, note } = where;
  if (whyNot) return <p className="voice-step-note">{whyNot}</p>;
  return (
    <>
      <p className="voice-step-note">{whoGets(where)} It only marks the place, and presses nothing.</p>
      <div className="voice-buttons">
        {apps.map(app => (
          <button key={app} type="button" className="ws-btn ws-btn--sm" disabled={looking !== null} onClick={once(() => { act({ act: 'show-where', plan: { id, revision, hash }, stepId, app, goesTo }); })}>
            {apps.length === 1 ? 'Show me where' : <>{'Show me where in '}<span className="voice-name">{app}</span></>}
          </button>
        ))}
      </div>
      <p className="voice-step-note" role="status">{looking === null ? note : <>{'Looking at the window of '}<span className="voice-name">{looking}</span>…</>}</p>
    </>
  );
}

const OPEN = new Set<VoicePlan['state']>(['proposed', 'approved', 'paused']);

/** What the user can do with a step now. */
function StepButtons({ plan, step, place, act }: Readonly<{ plan: VoicePlan; step: VoicePlanStep; place: number; act: Doing['act'] }>): ReactElement | null {
  if (!OPEN.has(plan.state) || step.state === 'done') return null;
  const hasFailed = step.state === 'failed';
  const canGo = plan.steps.length > 1 && step.state !== 'running';
  const onThis = (what: 'step-done' | 'remove-step') => once(() => { act({ act: what, plan: { id: plan.id, revision: plan.revision, hash: plan.hash }, stepId: step.id }); });
  return (
    <div className="voice-buttons">
      {step.isYours || hasFailed ? <button type="button" className="ws-btn ws-btn--sm ws-btn--primary" onClick={onThis('step-done')}>Done</button> : null}
      {hasFailed && !step.isYours ? <button type="button" className="ws-btn ws-btn--sm" onClick={once(() => { act({ act: 'try-again' }); })}>Try again</button> : null}
      <button type="button" className="ws-btn ws-btn--sm" aria-label={`Explain step ${place}`} onClick={() => { act({ act: 'explain', step: place }); }}>Explain</button>
      {canGo ? <button type="button" className="ws-btn ws-btn--sm" aria-label={`Take out step ${place}`} onClick={onThis('remove-step')}>Take out</button> : null}
    </div>
  );
}

function Step({ plan, step, place, act }: Readonly<{ plan: VoicePlan; step: VoicePlanStep; place: number; act: Doing['act'] }>): ReactElement {
  const { text, marks, apps, never, state, isYours, isNew, note, where, sessions } = step;
  return (
    <li className={`voice-step voice-step--${state}${isYours ? ' voice-step--yours' : ''}`} aria-current={isYours || state === 'running' ? 'step' : undefined}>
      <p className="voice-step-text">{text}</p>
      <p className="voice-tags">
        {STATES[state] ? <span className={`voice-state voice-state--${state}`}>{STATES[state]}</span> : null}
        {isNew ? <span className="voice-tag voice-tag--new">New</span> : null}
        {marks.map(mark => <span key={mark} className="voice-tag voice-tag--mark">{MARKS[mark] ?? mark}</span>)}
        {apps.map(app => <span key={app} className="voice-tag">{'Uses the screen of '}<span className="voice-name">{app}</span></span>)}
      </p>
      {never.map(({ app, why }) => <p key={app} className="voice-step-note">Axiboard never uses <span className="voice-name">{app}</span>: this step is yours. {why}</p>)}
      {note ? <p className="voice-step-note">{note}</p> : null}
      {where ? <Where plan={plan} stepId={step.id} where={where} act={act} /> : null}
      {/* Before the sessions, which are long: what failed is tried again from here. */}
      <StepButtons plan={plan} step={step} place={place} act={act} />
      {sessions.length ? (
        <>
          <h4 className="voice-heading">{sessions.length === 1 ? 'It starts a session' : `It starts ${sessions.length} sessions, together`}</h4>
          <ul className="voice-sessions">{sessions.map((session, index) => <Session key={index} session={session} act={act} />)}</ul>
        </>
      ) : null}
    </li>
  );
}

export function Steps({ plan, act }: Readonly<{ plan: VoicePlan; act: Doing['act'] }>): ReactElement {
  return (
    <>
      <ol className="voice-steps" aria-label="Steps">
        {plan.steps.map((step, index) => <Step key={step.id} plan={plan} step={step} place={index + 1} act={act} />)}
      </ol>
      {plan.gone.length ? (
        <section aria-label="Taken out" className="voice-plan-list">
          <h4 className="voice-heading">No longer in the plan</h4>
          <ul>{plan.gone.map((text, index) => <li key={index}><del>{text}</del></li>)}</ul>
        </section>
      ) : null}
    </>
  );
}
