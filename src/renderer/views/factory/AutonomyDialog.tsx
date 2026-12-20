// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What changing the level of autonomy does, before it is saved: going up, what will run without the user (for L3 the
// project's name is typed); going down, what stops. Apply saves it, and Apply and run the marked items now queues the marked work too.
import { useState } from 'react';
import type { ReactElement } from 'react';
import type { FactoryAutonomy } from '../../../common/factory/types';
import type { FactoryActionRequest } from '../../../common/ipc/factory-api';
import { factoryApi } from './api';
import { autonomyChange } from '../../../../shared/src/factory-consent-text';
import { DialogFrame, ErrorLine, openDialog } from './dialog';
import { autonomyLabel } from '../../../../shared/src/factory-labels';
import { useFactoryRequest } from './use-request';

interface AutonomyOptions {
  projectId: string;
  projectName: string;
  from: FactoryAutonomy;
  to: FactoryAutonomy;
  /** Jobs of the project merged so far: L3 waits for 10. */
  mergedCount: number;
  /** Items marked for the factory: the ones "Apply and run" queues (it queues nothing else). */
  marked: number;
}

/** The answer of an engine that changed the level and could not queue the work: the level is saved, so this dialog is out of date. */
const LEVEL_CHANGED = 'The level is now';

const NOTHING_MARKED = 'Nothing is marked: mark items in the plan, the todos or the issues, or use Run the queue.';

function runLabel(marked: number): string {
  if (marked === 0) return 'Apply and run the marked items now';
  const items = marked === 1 ? 'item' : 'items';
  return `Apply and run ${marked} marked ${items} now`;
}

function Points({ points }: Readonly<{ points: readonly string[] }>): ReactElement {
  return <ul className="fx-points">{points.map(point => <li key={point}>{point}</li>)}</ul>;
}

function AutonomyDialog({ projectId, projectName, from, to, mergedCount, marked, onClose }: AutonomyOptions & { onClose: () => void }): ReactElement {
  const change = autonomyChange(from, to, mergedCount);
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
    <DialogFrame title={`${autonomyLabel(to)} — ${projectName}`} onClose={onClose} onSubmit={() => { void apply(false); }}>
      <div className="fx-consent">
        <p className="fx-consent-intro">{`From ${autonomyLabel(from)}. ${change.intro}`}</p>
        <Points points={change.points} />
        {change.extras.map(extra => (
          <div key={extra.title}>
            <p className="fx-consent-intro">{extra.title}</p>
            <Points points={extra.points} />
          </div>
        ))}
        {change.typed ? (
          <label className="fx-typed">
            <span>Type the project name to confirm: <strong>{projectName}</strong></span>
            <input className="settings-input" type="text" aria-label="Project name" autoComplete="off" value={typed} onChange={event => setTyped(event.target.value)} />
          </label>
        ) : null}
      </div>
      <ErrorLine error={error} />
      <div className="new-session-actions">
        <span className="ws-flex"></span>
        <button type="button" className="new-session-cancel-btn" onClick={onClose}>{changed ? 'Close' : 'Cancel'}</button>
        <button type="button" className="fx-btn" disabled={!ready} onClick={() => { void apply(false); }}>Apply</button>
        <button
          type="button" className="new-session-start-btn" disabled={!ready || marked === 0} title={marked === 0 ? NOTHING_MARKED : undefined}
          onClick={() => { void apply(true); }}
        >
          {runLabel(marked)}
        </button>
      </div>
    </DialogFrame>
  );
}

/** Open the dialog for going from `from` to `to`; it closes itself when the engine took the change. */
export function showAutonomyDialog(options: AutonomyOptions): void {
  openDialog(close => <AutonomyDialog {...options} onClose={close} />);
}
