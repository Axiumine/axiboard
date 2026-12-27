// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Show me where", beside the step the user does now: one look at the window of
// its app for each click. Who gets the picture is above the button, to be read
// before the click that is the yes to it. Said, it counts only once that could
// be read, so the main process is told while it is in sight.
import { useMemo, useRef } from 'react';
import type { ReactElement } from 'react';
import type { VoicePlan, VoicePlanWhere } from '../../../../common/ipc/voice-plan-api';
import { useInSight } from '../../confirmations/answer-guards';
import { once } from './once';
import type { Doing } from './useBoard';

/** The line is short: there is no end of it to scroll to. */
const ALL_READ = { current: true };

const ONLY_MARKS = 'It only marks the place, and presses nothing.';
/** The local model was measured: about one of its marks in nine is in the wrong place (docs/guide.md). */
const whoGets = (goesTo: string | null): string =>
  goesTo === null ? `One picture of its window is looked at by the local model, and stays on this computer. ${ONLY_MARKS} It can be wrong: read what is there before you press it.` : `One picture of its window, with all it shows, goes to the model of ${goesTo}. ${ONLY_MARKS}`;

interface WhereProps {
  plan: Pick<VoicePlan, 'id' | 'revision' | 'hash'>;
  stepId: string;
  where: VoicePlanWhere;
  act: Doing['act'];
}

function WhoGets({ plan: { id, revision, hash }, stepId, goesTo }: Readonly<Pick<WhereProps, 'plan' | 'stepId'> & { goesTo: string | null }>): ReactElement {
  const line = useRef<HTMLParagraphElement>(null);
  const say = useMemo(
    () =>
      goesTo === null
        ? null
        : (isInSight: boolean) => {
            void window.api.voicePlanInSight({ id, revision, hash, where: { stepId, goesTo } }, isInSight);
          },
    [id, revision, hash, stepId, goesTo],
  );
  useInSight(line, { read: ALL_READ, say });
  return (
    <p className="voice-step-note" ref={line}>
      {whoGets(goesTo)}
    </p>
  );
}

function Status({ where: { looking, waits, note } }: Readonly<Pick<WhereProps, 'where'>>): ReactElement {
  if (looking === null) return <>{note}</>;
  return waits ? (
    <>{waits}</>
  ) : (
    <>
      {'Looking at the window of '}
      <span className="voice-name">{looking}</span>…
    </>
  );
}

export function Where({ plan, stepId, where, act }: Readonly<WhereProps>): ReactElement {
  const { apps, goesTo, whyNot, looking } = where;
  if (whyNot) return <p className="voice-step-note">{whyNot}</p>;
  const { id, revision, hash } = plan;
  return (
    <>
      <WhoGets plan={plan} stepId={stepId} goesTo={goesTo} />
      <div className="voice-buttons">
        {apps.map((app) => (
          <button
            key={app}
            type="button"
            className="ws-btn ws-btn--sm"
            disabled={looking !== null}
            onClick={once(() => {
              act({ act: 'show-where', plan: { id, revision, hash }, stepId, app, goesTo });
            })}
          >
            {apps.length === 1 ? (
              'Show me where'
            ) : (
              <>
                {'Show me where in '}
                <span className="voice-name">{app}</span>
              </>
            )}
          </button>
        ))}
      </div>
      <p className="voice-step-note" role="status">
        <Status where={where} />
      </p>
    </>
  );
}
