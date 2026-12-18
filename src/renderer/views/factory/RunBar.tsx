// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The run bar of the Factory tab: start, pause, stop, the slots, the level, the quota and the day's jobs.
import type { ReactElement } from 'react';
import type { FactoryLevel, FactoryState, QuotaView } from '../../../common/factory/types';
import { confirmOnTarget } from '../../ui/overlay-target';
import { factoryApi } from './api';
import { LevelSelect } from './LevelSelect';
import { mergeHint } from './model';
import { useFactoryRequest } from './use-request';
import type { FactoryRequest } from './use-request';

export interface RunBarProps {
  projectId: string;
  state: FactoryState;
  onPick: (mode: 'queue' | 'one') => void;
  onConsent: (what: 'merge' | 'autopilot' | 'unprotected') => void;
}

const PAUSED_BY = { quota: 'Paused: quota', unreadable: 'Paused: quota unreadable' } as const;

const percent = (value: number | null): string => (value === null ? '?' : `${Math.round(value)}%`);

/** The quota as the bar says it. */
function quotaText(quota: QuotaView | null): string {
  if (!quota || (quota.sessionPercent === null && quota.weekPercent === null)) return 'Quota unknown';
  return `Quota 5h ${percent(quota.sessionPercent)} · week ${percent(quota.weekPercent)}`;
}

function Buttons({ projectId, state, onPick, request }: Pick<RunBarProps, 'projectId' | 'state' | 'onPick'> & { request: FactoryRequest }): ReactElement {
  const { run } = request;
  const stopAll = (): void => {
    if (confirmOnTarget('Stop every running job?')) void run(() => factoryApi().factoryAction(projectId, { op: 'stop-all' }));
  };
  return (
    <div className="fx-run-buttons">
      <button type="button" className="fx-btn fx-btn-primary" onClick={() => onPick('queue')}>Run the queue</button>
      <button type="button" className="fx-btn" onClick={() => onPick('one')}>Run one item...</button>
      <button type="button" className="fx-btn" onClick={() => { void run(() => factoryApi().factoryAction(projectId, { op: 'pause', on: !state.paused })); }}>
        {state.paused ? 'Resume' : 'Pause'}
      </button>
      {state.running > 0 ? <button type="button" className="fx-btn fx-btn-danger" onClick={stopAll}>Stop all</button> : null}
    </div>
  );
}

function Quota({ quota }: Readonly<{ quota: QuotaView | null }>): ReactElement {
  return (
    <span className="fx-quota">
      <span>{quotaText(quota)}</span>
      {quota?.pausedBy ? <span className="fx-paused">{PAUSED_BY[quota.pausedBy]}</span> : null}
    </span>
  );
}

export function RunBar({ projectId, state, onPick, onConsent }: Readonly<RunBarProps>): ReactElement {
  const request = useFactoryRequest();
  const { settings } = state;
  const lock = mergeHint(state.mergedCount ?? 0);

  const pickLevel = (level: FactoryLevel): void => {
    if (level === 'merge' && !settings.mergeConsentAt) {
      onConsent('merge');
      return;
    }
    void request.run(() => factoryApi().saveFactorySettings(projectId, { level }));
  };

  return (
    <div className="fx-runbar">
      <Buttons projectId={projectId} state={state} onPick={onPick} request={request} />
      <span className="fx-slots">Slots {state.running}/{settings.concurrency}</span>
      <label className="fx-level-field">
        <span>Level</span>
        <LevelSelect value={settings.level} label="Level" mergeLocked={lock !== null} onChange={pickLevel} />
      </label>
      {lock === null ? null : <span className="fx-hint">{lock}</span>}
      <Quota quota={state.quota} />
      <span className="fx-today">Today {state.startedToday}/{settings.dailyJobs} jobs</span>
      {request.error === null ? null : <div className="fx-error" role="alert">{request.error}</div>}
    </div>
  );
}
