// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The run bar of the Factory tab: start, pause, stop, the slots, the level of autonomy, the quota and the day's jobs.
import type { ReactElement } from 'react';
import { autonomyOfSettings } from '../../../common/factory/settings';
import type { FactoryAutonomy, FactoryState, QuotaView } from '../../../common/factory/types';
import { confirmOnTarget } from '../../ui/overlay-target';
import { factoryApi } from './api';
import { showAutonomyDialog } from './AutonomyDialog';
import { AutonomySelect } from './AutonomySelect';
import { autonomyInfo } from './labels';
import { mergeHint } from './model';
import { ProviderPauseChips } from './ProviderPauseChips';
import { useFactoryRequest } from './use-request';
import type { FactoryRequest } from './use-request';

export interface RunBarProps {
  projectId: string;
  projectName: string;
  state: FactoryState;
  onPick: (mode: 'queue' | 'one') => void;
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

/** The machine's load and free memory as the engine last read them, for the chip that says the factory waits for them. */
function machineText(resources: FactoryState['resources']): string {
  return resources === undefined
    ? 'The machine is busy: a new stage starts when it has room.'
    : `Load ${resources.load.toFixed(1)} on ${resources.cpus} CPUs, ${resources.freeMb} MB of memory free. A new stage starts when the machine has room.`;
}

/** The chip of a pause the user or the engine made: the engine says why beside it (the breaker, Stop all). */
function PausedByUser({ why }: Readonly<{ why: string | undefined }>): ReactElement {
  return (
    <>
      <span className="fx-paused fx-paused-chip" title={why}>Paused</span>
      {why === undefined ? null : <span className="fx-hint fx-paused-why">{why}</span>}
    </>
  );
}

/** Why no new stage starts: a chip for the user's pause, one for the quota's and one for the machine's. */
function PausedChips({ state }: Readonly<{ state: FactoryState }>): ReactElement | null {
  const { paused, quota, waitingFor } = state;
  const byQuota = quota?.pausedBy ? PAUSED_BY[quota.pausedBy] : null;
  const byMachine = waitingFor === 'resources';
  if (!paused && byQuota === null && !byMachine) return null;
  return (
    <span className="fx-run-status">
      {paused ? <PausedByUser why={state.settings.pausedWhy} /> : null}
      {byQuota === null ? null : <span className="fx-paused fx-paused-chip">{byQuota}</span>}
      {byMachine ? <span className="fx-paused fx-paused-chip" title={machineText(state.resources)}>Waiting for CPU or memory</span> : null}
    </span>
  );
}

/** On Windows and Linux the app has no background service: what starts work by itself runs while Axiboard is open. */
const needsOpenApp = (): boolean => window.api.platform === 'win32' || window.api.platform === 'linux';

export function RunBar({ projectId, projectName, state, onPick }: Readonly<RunBarProps>): ReactElement {
  const request = useFactoryRequest();
  const { settings } = state;
  const lock = mergeHint(state.mergedCount ?? 0);
  const autonomy = autonomyOfSettings(settings);
  const alone = autonomy === 'pr' || autonomy === 'merge';

  const pickAutonomy = (to: FactoryAutonomy): void => {
    if (to !== autonomy) showAutonomyDialog({ projectId, projectName, from: autonomy, to, mergedCount: state.mergedCount ?? 0, marked: state.marks.length });
  };

  return (
    <>
      <div className="fx-runbar">
        <Buttons projectId={projectId} state={state} onPick={onPick} request={request} />
        <PausedChips state={state} />
        <ProviderPauseChips state={state} />
        <span className="fx-slots">Slots {state.running}/{settings.concurrency}</span>
        <label className="fx-level-field">
          <span>Autonomy</span>
          <AutonomySelect value={autonomy} mergeLock={lock} onPick={pickAutonomy} />
        </label>
        <span className="fx-quota">{quotaText(state.quota)}</span>
        <span className="fx-today">Today {state.startedToday}/{settings.dailyJobs} jobs</span>
        {request.error === null ? null : <div className="fx-error" role="alert">{request.error}</div>}
      </div>
      <div className="fx-hint fx-runbar-note">{autonomyInfo(autonomy).description}</div>
      {alone && needsOpenApp() ? <div className="fx-hint fx-runbar-note fx-autopilot-open">Works only while Axiboard is open.</div> : null}
      {lock === null ? null : <div className="fx-hint fx-runbar-note">{lock}</div>}
    </>
  );
}
