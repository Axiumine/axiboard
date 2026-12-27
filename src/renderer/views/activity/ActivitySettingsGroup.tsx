// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The "Activity" group of the project's Settings tab: what the project keeps of its agents' work, as switches that save at
// once (all on until turned off, but the memory updates), and the download of its history. Without the index there is nothing to
// show, so the others are off and say why; the
// index is not turned off before the user has said they are sure, since that deletes what is kept.
import { useState } from 'react';
import type { ReactElement } from 'react';
import { ACTIVITY_USES } from '../../../../shared/src/activity-text';
import type { ActivitySettings, ActivityUse } from '../../../../shared/src/activity-types';
import { confirmDestructive } from '../../ui/form-dialog';
import { showHistoryDialog } from './HistoryDialog';
import { useActivitySettings } from './use-activity-settings';

export const INDEX_OFF_WARNING = "Turning the index off deletes what Axiboard keeps of this project's activity: the actions, the tokens, the signals and the reviews. They are read again from the transcripts if you turn it on.";
export const NEEDS_INDEX = 'Needs the index of the actions.';

/** One thing the project keeps: its switch, off with the reason while there is no index. */
function UseRow({ use, label, hint, settings, onChange }: Readonly<{ use: ActivityUse; label: string; hint: string; settings: ActivitySettings | null; onChange: (on: boolean) => void }>): ReactElement {
  const blocked = settings !== null && use !== 'index' && !settings.index;
  return (
    <div className="ws-row" id={`ws-set-activity-${use}`}>
      <div className="ws-row-k">
        <b>{label}</b>
        <span>{hint}</span>
        {blocked ? <span className="ac-reason">{NEEDS_INDEX}</span> : null}
      </div>
      <div className="ws-row-v">
        <label className="ws-check ws-check--switch">
          <input
            type="checkbox"
            className="ws-switch-input"
            aria-label={label}
            checked={settings?.[use] ?? false}
            disabled={settings === null || blocked}
            onChange={(event) => {
              onChange(event.currentTarget.checked);
            }}
          />
          <span className="ws-switch"></span>
        </label>
      </div>
    </div>
  );
}

function HistoryRow({ projectId }: Readonly<{ projectId: string }>): ReactElement {
  return (
    <div className="ws-row" id="ws-set-activity-history">
      <div className="ws-row-k">
        <b>History of the project</b>
        <span>A file with the brief, the sessions and what they did, to keep or to hand over. Without the index only the PRD and the legend can be written.</span>
      </div>
      <div className="ws-row-v">
        <button type="button" className="ws-ghost ws-ghost--sm" onClick={() => showHistoryDialog(projectId)}>
          Download the history…
        </button>
      </div>
    </div>
  );
}

export function ActivitySettingsGroup({ projectId }: Readonly<{ projectId: string }>): ReactElement {
  const { settings, save } = useActivitySettings(projectId);
  const [error, setError] = useState<string | null>(null);
  const change = async (use: ActivityUse, on: boolean): Promise<void> => {
    if (use === 'index' && !on && !(await confirmDestructive(INDEX_OFF_WARNING))) return;
    setError(await save(use, on));
  };
  return (
    <>
      <div className="ws-sec">
        <span>Activity</span>
      </div>
      <div className="ws-card" id="ws-set-activity">
        {ACTIVITY_USES.map(({ use, label, hint }) => (
          <UseRow key={use} use={use} label={label} hint={hint} settings={settings} onChange={(on) => void change(use, on)} />
        ))}
        {error === null ? null : (
          <div className="ws-item ac-error" role="alert">
            {error}
          </div>
        )}
        <HistoryRow projectId={projectId} />
      </div>
    </>
  );
}
