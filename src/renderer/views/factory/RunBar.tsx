// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The run bar of the Factory tab: start, pause, stop, the slots, the level of autonomy, the quota and the day's jobs.
import { Fragment } from 'react';
import type { ReactElement } from 'react';
import { autonomyOfSettings } from '../../../common/factory/settings';
import type { FactoryAutonomy, FactoryState } from '../../../common/factory/types';
import { OPEN_APP_NOTE, RUN_TEXT, quotaText, runChips, slotsText, todayText } from '../../../../shared/src/factory-run-text';
import { confirmOnTarget } from '../../ui/overlay-target';
import { factoryApi } from './api';
import { showAutonomyDialog } from './AutonomyDialog';
import { AutonomySelect } from './AutonomySelect';
import { autonomyInfo } from '../../../../shared/src/factory-labels';
import { mergeHint } from '../../../../shared/src/factory-board-model';
import { ProviderPauseChips } from './ProviderPauseChips';
import { useFactoryRequest } from './use-request';
import type { FactoryRequest } from './use-request';

export interface RunBarProps {
  projectId: string;
  projectName: string;
  state: FactoryState;
  onPick: (mode: 'queue' | 'one') => void;
}

function Buttons({ projectId, state, onPick, request }: Pick<RunBarProps, 'projectId' | 'state' | 'onPick'> & { request: FactoryRequest }): ReactElement {
  const { run } = request;
  const stopAll = (): void => {
    if (confirmOnTarget(RUN_TEXT.stopQuestion)) void run(() => factoryApi().factoryAction(projectId, { op: 'stop-all' }));
  };
  return (
    <div className="fx-run-buttons">
      <button type="button" className="fx-btn fx-btn-primary" onClick={() => onPick('queue')}>{RUN_TEXT.queue}</button>
      <button type="button" className="fx-btn" onClick={() => onPick('one')}>{RUN_TEXT.one}</button>
      <button type="button" className="fx-btn" onClick={() => { void run(() => factoryApi().factoryAction(projectId, { op: 'pause', on: !state.paused })); }}>
        {state.paused ? RUN_TEXT.resume : RUN_TEXT.pause}
      </button>
      {state.running > 0 ? <button type="button" className="fx-btn fx-btn-danger" onClick={stopAll}>{RUN_TEXT.stopAll}</button> : null}
    </div>
  );
}

/** The chip of a pause the user or the engine made: the engine says why beside it (the breaker, Stop all). */
function Chips({ state }: Readonly<{ state: FactoryState }>): ReactElement | null {
  const chips = runChips({ paused: state.paused, pausedWhy: state.settings.pausedWhy, quota: state.quota, waitingFor: state.waitingFor, resources: state.resources });
  if (chips.length === 0) return null;
  return (
    <span className="fx-run-status">
      {chips.map(chip => (
        <Fragment key={chip.key}>
          <span className="fx-paused fx-paused-chip" title={chip.title}>{chip.label}</span>
          {chip.why === undefined ? null : <span className="fx-hint fx-paused-why">{chip.why}</span>}
        </Fragment>
      ))}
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
        <Chips state={state} />
        <ProviderPauseChips state={state} />
        <span className="fx-slots">{slotsText(state.running, settings.concurrency)}</span>
        <label className="fx-level-field">
          <span>{RUN_TEXT.autonomy}</span>
          <AutonomySelect value={autonomy} mergeLock={lock} onPick={pickAutonomy} />
        </label>
        <span className="fx-quota">{quotaText(state.quota)}</span>
        <span className="fx-today">{todayText(state.startedToday, settings.dailyJobs)}</span>
        {request.error === null ? null : <div className="fx-error" role="alert">{request.error}</div>}
      </div>
      <div className="fx-hint fx-runbar-note">{autonomyInfo(autonomy).description}</div>
      {alone && needsOpenApp() ? <div className="fx-hint fx-runbar-note fx-autopilot-open">{OPEN_APP_NOTE}</div> : null}
      {lock === null ? null : <div className="fx-hint fx-runbar-note">{lock}</div>}
    </>
  );
}
