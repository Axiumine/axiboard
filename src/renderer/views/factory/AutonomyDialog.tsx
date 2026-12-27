// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What changing the level of autonomy does, before it is saved: going up, what will run without the user (for L3 the
// project's name is typed); going down, what stops. Apply saves it, and Apply and run the marked items now queues the marked work too.
import { useState } from 'react';
import type { ReactElement } from 'react';
import type { FactoryAutonomy } from '../../../common/factory/types';
import type { FactoryActionRequest } from '../../../common/ipc/factory-api';
import { factoryApi } from './api';
import { LEVEL_CHANGED, NOTHING_MARKED, TYPED_LABEL, autonomyChange, fromLine, runLabel } from '../../../../shared/src/factory-consent-text';
import { DialogFrame, ErrorLine, openDialog } from './dialog';
import { autonomyLabel } from '../../../../shared/src/factory-labels';
import { Points, TextBlocks } from './TextBlocks';
import { useFactoryRequest } from './use-request';

interface AutonomyOptions {
  projectId: string;
  projectName: string;
  from: FactoryAutonomy;
  to: FactoryAutonomy;
  /** Items marked for the factory: the ones "Apply and run" queues (it queues nothing else). */
  marked: number;
}

/** For L3: the project's name, typed to confirm. */
function TypedName({ projectName, typed, onType }: Readonly<{ projectName: string; typed: string; onType: (typed: string) => void }>): ReactElement {
  return (
    <label className="fx-typed">
      <span>
        {TYPED_LABEL}: <strong>{projectName}</strong>
      </span>
      <input className="settings-input" type="text" aria-label="Project name" autoComplete="off" value={typed} onChange={(event) => onType(event.target.value)} />
    </label>
  );
}

interface ActionsProps {
  /** The level changed under the dialog: all there is to do is close it. */
  changed: boolean;
  ready: boolean;
  marked: number;
  onClose: () => void;
  onApply: (runNow: boolean) => void;
}

function AutonomyActions({ changed, ready, marked, onClose, onApply }: Readonly<ActionsProps>): ReactElement {
  return (
    <div className="new-session-actions">
      <span className="ws-flex"></span>
      <button type="button" className="new-session-cancel-btn" onClick={onClose}>
        {changed ? 'Close' : 'Cancel'}
      </button>
      <button type="button" className="fx-btn" disabled={!ready} onClick={() => onApply(false)}>
        Apply
      </button>
      <button type="button" className="new-session-start-btn" disabled={!ready || marked === 0} title={marked === 0 ? NOTHING_MARKED : undefined} onClick={() => onApply(true)}>
        {runLabel(marked)}
      </button>
    </div>
  );
}

function AutonomyDialog({ projectId, projectName, from, to, marked, onClose }: AutonomyOptions & { onClose: () => void }): ReactElement {
  const change = autonomyChange(from, to);
  const [typed, setTyped] = useState('');
  const { error, busy, run } = useFactoryRequest();
  const changed = error?.startsWith(LEVEL_CHANGED) === true;
  const ready = !busy && !changed && (!change.typed || typed === projectName);

  const apply = async (runNow: boolean): Promise<void> => {
    if (!ready) return;
    const action: FactoryActionRequest = { op: 'autonomy', to, ...(change.typed ? { typed } : {}), ...(runNow ? { runNow } : {}) };
    if (await run(() => factoryApi().factoryAction(projectId, action))) onClose();
  };

  return (
    <DialogFrame
      title={`${autonomyLabel(to)} — ${projectName}`}
      onClose={onClose}
      onSubmit={() => {
        void apply(false);
      }}
    >
      <div className="fx-consent">
        <p className="fx-consent-intro">{fromLine(from, change)}</p>
        <Points points={change.points} />
        <TextBlocks blocks={change.extras} />
        {change.typed ? <TypedName projectName={projectName} typed={typed} onType={setTyped} /> : null}
      </div>
      <ErrorLine error={error} />
      <AutonomyActions
        changed={changed}
        ready={ready}
        marked={marked}
        onClose={onClose}
        onApply={(runNow) => {
          void apply(runNow);
        }}
      />
    </DialogFrame>
  );
}

/** Open the dialog for going from `from` to `to`; it closes itself when the engine took the change. */
export function showAutonomyDialog(options: AutonomyOptions): void {
  openDialog((close) => <AutonomyDialog {...options} onClose={close} />);
}
