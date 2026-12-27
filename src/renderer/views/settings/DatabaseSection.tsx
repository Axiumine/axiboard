// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › Application › Database: the room Axiboard's database takes on this
// computer, what fills it, and the button that gives back what is empty
// (src/main/maintenance).
import * as React from 'react';
import { COMPACT_HELP, compactedText, spaceText } from '../../../../shared/src/maintenance-text';
import type { DatabaseState } from '../../../../shared/src/maintenance-types';
import type { MaintenanceApi } from '../../../common/ipc/maintenance-api';
import { useIpcEvent } from '../../state/useIpcEvent';

/** What the call answers: nothing, in a page whose api is a stand-in. */
type Answer = Awaited<ReturnType<MaintenanceApi['getDatabaseSpace']>> | undefined;

/** The part of window.api that is there: the page of an old test has none of it. */
const maintenanceApi = (): Partial<MaintenanceApi> | undefined => window.api;

/** The state of the database, read again each time the main process says that it changed; null until it is known. */
function useDatabase(): DatabaseState | null {
  const api = maintenanceApi();
  const [state, setState] = React.useState<DatabaseState | null>(null);
  const [round, setRound] = React.useState(0);
  React.useEffect(() => {
    let isShown = true;
    void api?.getDatabaseSpace?.().then((answer: Answer) => {
      if (isShown && answer && !('error' in answer)) setState(answer);
    });
    return () => {
      isShown = false;
    };
  }, [api, round]);
  useIpcEvent(api?.onDatabaseChanged, () => {
    setRound((before) => before + 1);
  });
  return state;
}

export function DatabaseSection(): React.ReactElement {
  const state = useDatabase();
  const [said, setSaid] = React.useState('');
  const compact = async (): Promise<void> => {
    setSaid('');
    const answer = await window.api.compactDatabase();
    setSaid('error' in answer ? `It was not compacted. ${answer.error}` : compactedText(answer));
  };
  const isCompacting = state?.compacting ?? false;
  return (
    <div className="settings-section" id="sv-database">
      <div className="settings-section-title">Database</div>
      <div className="settings-field">
        <div className="settings-field-info">
          <span className="settings-label">Space on disk</span>
          <div className="settings-description" id="sv-database-space">
            {state ? spaceText(state) : 'Reading…'}
          </div>
          <div className="settings-description" id="sv-database-status" role="status">
            {said}
          </div>
          <div className="settings-description">{COMPACT_HELP}</div>
        </div>
        <div className="settings-field-control">
          <button
            type="button"
            className="settings-check-updates-btn"
            id="sv-database-compact"
            disabled={state === null || isCompacting}
            onClick={() => {
              void compact();
            }}
          >
            {isCompacting ? 'Compacting…' : 'Compact now'}
          </button>
        </div>
      </div>
    </div>
  );
}
