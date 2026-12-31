// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Ask Reviewer: the agent, the CLI it runs on (another than the session's when there is one), what will be sent to
// whom, and the verdicts so far. Nothing is sent before the button.
import { useCallback, useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import type { AgentProfileRow } from '../../../../shared/src/agent-profile';
import type { AgentReview, AgentReviewPreview, AgentReviewRequest } from '../../../common/ipc/agents-review-api';
import { present } from '../../../common/present';
import { confirmOnTarget } from '../../ui/overlay-target';
import { QualityDialog } from './QualityDialog';
import { ReviewVerdicts } from './ReviewVerdicts';
import { reviewsAsked } from './reviews-asked';

interface Props {
  sessionId: string;
  agents: readonly AgentProfileRow[];
  onClose: () => void;
}

/** The reviewer's template first, else the first agent: the dialog is opened with one at least. */
const firstReviewer = (agents: readonly AgentProfileRow[]): string => present(agents.find((agent) => /review/i.test(agent.name)) ?? agents[0], 'agent').id;

function useReview(sessionId: string, agents: readonly AgentProfileRow[]) {
  const [profileId, setProfile] = useState(() => firstReviewer(agents));
  const [cli, setCli] = useState('');
  const [folder, setFolder] = useState('');
  const [preview, setPreview] = useState<AgentReviewPreview | null>(null);
  const [reviews, setReviews] = useState<AgentReview[]>([]);
  const [error, setError] = useState('');
  const [isBusy, setBusy] = useState(false);
  const request = useCallback((): AgentReviewRequest => ({ sessionId, profileId, ...(cli ? { cli } : {}), ...(folder ? { folder } : {}) }), [sessionId, profileId, cli, folder]);
  const read = useCallback(async (): Promise<void> => setReviews(await window.api.getAgentReviews(sessionId)), [sessionId]);
  useEffect(() => {
    void read();
  }, [read]);
  useEffect(() => {
    let stale = false;
    setPreview(null);
    void window.api.previewAgentReview(request()).then((answer) => {
      if (stale) return;
      setError('error' in answer ? answer.error : '');
      if (!('error' in answer)) setPreview(answer);
    });
    return () => {
      stale = true;
    };
  }, [request]);
  const ask = async (): Promise<void> => {
    setBusy(true);
    setError('');
    const answer = await window.api.askAgentReview(request());
    setBusy(false);
    if ('error' in answer) setError(answer.error);
    else {
      reviewsAsked.set(reviewsAsked.get() + 1);
      await read();
    }
  };
  const passOver = async (): Promise<void> => {
    const landing = preview?.landing;
    if (!landing || !confirmOnTarget(`${landing.reason}\n\nLet it land without a pass?`)) return;
    const answer = await window.api.allowAgentLanding(landing);
    if ('error' in answer) setError(answer.error);
    else {
      setPreview({ ...preview, landing: null });
      await read();
    }
  };
  return { profileId, setProfile, setCli, setFolder, preview, reviews, error, isBusy, ask, passOver };
}

/** Which repository is judged, when the session has more than one. */
function Repository({ preview, onPick }: Readonly<{ preview: AgentReviewPreview; onPick: (folder: string) => void }>): ReactElement {
  if (preview.folders.length < 2) return <div className="agp-dim">Repository: {preview.folder}</div>;
  return (
    <select className="settings-select" aria-label="Repository" value={preview.folder} onChange={(event) => onPick(event.target.value)}>
      {preview.folders.map((one) => (
        <option key={one} value={one}>
          {one}
        </option>
      ))}
    </select>
  );
}

function Sent({ preview }: Readonly<{ preview: AgentReviewPreview }>): ReactElement {
  return (
    <div className="agp-ask-note">
      The request, the plan and the diff of {preview.files} files ({Math.ceil(preview.chars / 1000)}k characters{preview.cut ? ', cut' : ''}, {preview.masked} secrets masked) go to {preview.provider}. It has no tool and no file, so it changes nothing.
      {preview.sameCli ? ' This is the CLI that did the work: not an independent model.' : ''}
    </div>
  );
}

export function ReviewDialog({ sessionId, agents, onClose }: Readonly<Props>): ReactElement {
  const form = useReview(sessionId, agents);
  const actions = (
    <button type="button" className="new-session-start-btn" disabled={!form.preview || form.isBusy} onClick={() => void form.ask()}>
      {form.isBusy ? 'Reviewing…' : 'Ask for the review'}
    </button>
  );
  return (
    <QualityDialog title="Ask a review" error={form.error} actions={actions} onClose={onClose}>
      <select className="settings-select" aria-label="Reviewer" value={form.profileId} onChange={(event) => form.setProfile(event.target.value)}>
        {agents.map((agent) => (
          <option key={agent.id} value={agent.id}>
            {agent.name}
          </option>
        ))}
      </select>
      {form.preview ? (
        <>
          <select className="settings-select" aria-label="CLI of the review" value={form.preview.cli} onChange={(event) => form.setCli(event.target.value)}>
            {form.preview.clis.map((one) => (
              <option key={one.id} value={one.id}>
                {one.label}
              </option>
            ))}
          </select>
          <Repository preview={form.preview} onPick={form.setFolder} />
          <Sent preview={form.preview} />
        </>
      ) : null}
      {form.preview?.landing ? (
        <div className="agp-ask-note">
          {form.preview.landing.reason}{' '}
          <button type="button" className="ws-btn ws-btn--sm" onClick={() => void form.passOver()}>
            Let it land anyway…
          </button>
        </div>
      ) : null}
      <ReviewVerdicts reviews={form.reviews} />
    </QualityDialog>
  );
}
