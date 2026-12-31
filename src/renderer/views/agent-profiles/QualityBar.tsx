// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Beside Ask an agent: the last verdict on the session's work, and the note of a session that is back from Later.
import { useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import type { AgentResumeNote, AgentReview } from '../../../common/ipc/agents-review-api';
import { openDuelCompare, openReview } from './quality-open';
import { VERDICT_TEXT } from './ReviewVerdicts';

/** How often the branch is looked at again, to say when a verdict is outdated. */
const LOOK_MS = 20_000;

function useLooked<T>(read: () => Promise<T>, empty: T, everyMs: number): [T, (value: T) => void] {
  const [value, setValue] = useState<T>(empty);
  useEffect(() => {
    let stale = false;
    const look = async (): Promise<void> => {
      const found = await read().catch(() => empty);
      if (!stale) setValue(found);
    };
    void look();
    const timer = window.setInterval(() => void look(), everyMs);
    return () => {
      stale = true;
      window.clearInterval(timer);
    };
    // Read once for each session: the component is keyed by it.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read and empty are made anew at each draw
  }, [everyMs]);
  return [value, setValue];
}

function Verdict({ sessionId }: Readonly<{ sessionId: string }>): ReactElement | null {
  const [reviews] = useLooked<AgentReview[]>(() => window.api.getAgentReviews(sessionId), [], LOOK_MS);
  const last = reviews[0];
  if (!last) return null;
  return (
    <button type="button" className={`ws-btn ws-btn--sm agp-verdict-${last.verdict}`} title={last.summary} onClick={() => void openReview(sessionId)}>
      Review: {VERDICT_TEXT[last.verdict]}
      {last.stale ? ' (outdated)' : ''}
    </button>
  );
}

/** Also in a pane of a split view, where the header of the window is not on screen. */
export function ResumeNote({ sessionId }: Readonly<{ sessionId: string }>): ReactElement | null {
  const [note, setNote] = useLooked<AgentResumeNote | null>(() => window.api.getAgentResumeNote(sessionId), null, LOOK_MS);
  if (!note) return null;
  const dismiss = (): void => {
    setNote(null);
    void window.api.dismissAgentResumeNote(sessionId);
  };
  return (
    <div className="agp-resume" role="note">
      <b>Back from Later</b>
      {note.note ? <div>Your note: {note.note}</div> : null}
      {note.lastSentence ? <div>Last said: {note.lastSentence}</div> : null}
      {note.files.length ? <div>Files: {note.files.join(', ')}</div> : null}
      {note.pullRequests.map((request) => (
        <div key={request.url}>
          {request.url} · {request.state.toLowerCase()}
        </div>
      ))}
      <button type="button" className="ws-btn ws-btn--sm" onClick={dismiss}>
        Got it
      </button>
    </div>
  );
}

/** Only a session that is one of a two-agent try has it. */
function Tries({ sessionId }: Readonly<{ sessionId: string }>): ReactElement | null {
  const [isTry, setTry] = useState(false);
  useEffect(() => {
    let stale = false;
    void window.api.getAgentDuel(sessionId).then((duel) => {
      if (!stale) setTry(!!duel && !('error' in duel));
    });
    return () => {
      stale = true;
    };
  }, [sessionId]);
  if (!isTry) return null;
  return (
    <button type="button" className="ws-btn ws-btn--sm" onClick={() => openDuelCompare(sessionId)}>
      Compare the two tries
    </button>
  );
}

export function QualityBar({ sessionId }: Readonly<{ sessionId: string }>): ReactElement {
  return (
    <>
      <Verdict sessionId={sessionId} />
      <Tries sessionId={sessionId} />
      <ResumeNote sessionId={sessionId} />
    </>
  );
}
