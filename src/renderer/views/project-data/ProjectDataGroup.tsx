// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The "Data" group of the project's Settings tab: about how much of Axiboard's database is of the project, and the dialog that
// deletes what is old.
import { useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { OLD_DATA_HELP, projectSpaceText } from '../../../../shared/src/maintenance-text';
import { useIpcEvent } from '../../state/useIpcEvent';
import { maintenanceApi, readProjectData } from './api';
import { showOldDataDialog } from './OldDataDialog';

/** What the group says of the room; read again each time the database says that it changed. */
function useRoom(projectId: string): string {
  const [said, setSaid] = useState('Reading…');
  const [round, setRound] = useState(0);
  useEffect(() => {
    let isShown = true;
    void readProjectData(projectId).then((answer) => {
      if (isShown) setSaid('error' in answer ? answer.error : projectSpaceText(answer.bytes));
    });
    return () => {
      isShown = false;
    };
  }, [projectId, round]);
  useIpcEvent(maintenanceApi()?.onDatabaseChanged, () => {
    setRound((before) => before + 1);
  });
  return said;
}

export function ProjectDataGroup({ projectId }: Readonly<{ projectId: string }>): ReactElement {
  const room = useRoom(projectId);
  return (
    <>
      <div className="ws-sec">
        <span>Data</span>
      </div>
      <div className="ws-card" id="ws-set-data">
        <div className="ws-row">
          <div className="ws-row-k">
            <b>Space</b>
            <span id="ws-set-data-space">{room}</span>
          </div>
        </div>
        <div className="ws-row" id="ws-set-data-old">
          <div className="ws-row-k">
            <b>Old data</b>
            <span>{OLD_DATA_HELP}</span>
          </div>
          <div className="ws-row-v">
            <button
              type="button"
              className="ws-ghost ws-ghost--sm"
              onClick={() => {
                showOldDataDialog(projectId);
              }}
            >
              Delete old data…
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
