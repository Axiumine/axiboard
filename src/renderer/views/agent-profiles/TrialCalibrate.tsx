// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Calibrate a reviewer: errors planted by rule in good diffs of a repository, and the same diffs as they are.
import { useState } from 'react';
import type { ReactElement } from 'react';
import type { AgentProfile } from '../../../../shared/src/agent-profile';
import { calibrationScore, type CalibrationRun, type TrialOverview } from '../../../../shared/src/agent-trials';
import { TRIAL_WORDS, calibrationOutcome, calibrationText } from '../../../../shared/src/agents-away-trials';
import { confirmOnTarget } from '../../ui/overlay-target';
import { changing } from './agent-changes';
import { CLI_NAMES } from './agent-look';
import { TrialPlace } from './TrialPlace';

async function calibrate(agent: AgentProfile, place: { projectId: string; folder: string }, reload: () => void): Promise<void> {
  const { projectId, folder } = place;
  const plan = await changing(() => window.api.planAgentCalibration(agent.id, projectId, folder));
  if (!plan) return;
  const text = calibrationText(agent.name, CLI_NAMES[agent.cli], plan);
  if (!confirmOnTarget(text)) return;
  await changing(() => window.api.startAgentCalibration(agent.id, projectId, folder));
  reload();
}

function Result({ last }: Readonly<{ last: CalibrationRun }>): ReactElement {
  if (last.state === 'running') {
    return (
      <div className="ws-card-text" role="status">
        Running · {last.done} of {last.total} questions
      </div>
    );
  }
  const { found, planted, alarms, clean, unread } = calibrationScore(last.rows);
  return (
    <>
      <div className="ws-card-text">
        <b>
          Found {found} of {planted} planted errors, {alarms} false alarms on {clean} clean diffs.
        </b>
        {unread ? ` ${unread} answers could not be read.` : ''}
        {last.state === 'done' ? '' : ' The calibration did not finish.'}
        {last.error ? <div className="agp-warning">{last.error}</div> : null}
      </div>
      {last.rows.map((row) => (
        <details key={`${row.commit}:${row.planted ? 'planted' : 'clean'}`} className="agp-trial-result">
          <summary>
            {row.subject} · {calibrationOutcome(row)}
          </summary>
          {row.planted ? (
            <div className="agp-dim">
              Planted in {row.planted.file}:{row.planted.line}
            </div>
          ) : null}
          <pre className="agp-check-detail">{row.note || TRIAL_WORDS.noFinding}</pre>
        </details>
      ))}
    </>
  );
}

export function TrialCalibrate({ agent, trials, reload }: Readonly<{ agent: AgentProfile; trials: TrialOverview; reload: () => void }>): ReactElement {
  const [place, setPlace] = useState({ projectId: '', folder: '' });
  const { busyWith, calibration } = trials;
  const isRunning = busyWith === agent.id && calibration?.state === 'running';
  return (
    <div className="ws-card">
      <div className="ws-card-h">
        <span className="ws-card-title">{TRIAL_WORDS.calibrate}</span>
        <span className="ws-card-meta">{TRIAL_WORDS.calibrateMeta}</span>
      </div>
      <div className="agp-form">
        <TrialPlace projectId={place.projectId} folder={place.folder} onPick={setPlace} onFolder={(folder) => setPlace((before) => ({ ...before, folder }))} />
        <div className="agp-buttons">
          {isRunning ? (
            <button type="button" className="ws-btn ws-btn--sm agp-stop" onClick={() => void changing(() => window.api.stopAgentTrials()).then(reload)}>
              Stop
            </button>
          ) : (
            <button type="button" className="ws-btn ws-btn--sm agp-calibrate" disabled={!!busyWith || !place.folder} onClick={() => void calibrate(agent, place, reload)}>
              Calibrate…
            </button>
          )}
        </div>
      </div>
      {calibration ? <Result last={calibration} /> : null}
    </div>
  );
}
