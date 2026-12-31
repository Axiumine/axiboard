// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The form of a case, new, changed or filled in from work that was turned down. Saving it approves its commands.
import type { ReactElement } from 'react';
import { TRIAL_NAME_MAX, TRIAL_REQUEST_MAX, type TrialCaseDraft } from '../../../../shared/src/agent-trials';
import { changing } from './agent-changes';
import { TrialExpectations } from './TrialExpectations';
import { TrialPlace } from './TrialPlace';
import { editedCase } from './trials-reads';

type Change = (change: Partial<TrialCaseDraft>) => void;

async function save(agentId: string, draft: TrialCaseDraft, reload: () => void): Promise<void> {
  if (!(await changing(() => window.api.saveAgentTrial(agentId, draft)))) return;
  editedCase.set(null);
  reload();
}

export function TrialCaseEditor({ agentId, draft, reload }: Readonly<{ agentId: string; draft: TrialCaseDraft; reload: () => void }>): ReactElement {
  // Over the case as it is now: two changes in one go must both stay.
  const set: Change = (change) => editedCase.set({ agentId, draft: { ...(editedCase.get()?.draft ?? draft), ...change } });
  return (
    <form
      className="ws-card agp-form"
      onSubmit={(event) => {
        event.preventDefault();
        void save(agentId, draft, reload);
      }}
    >
      <input className="settings-input" aria-label="Name" placeholder="Name" autoFocus maxLength={TRIAL_NAME_MAX} value={draft.name} onChange={(event) => set({ name: event.target.value })} />
      <textarea className="settings-input agp-area" aria-label="Request" rows={4} maxLength={TRIAL_REQUEST_MAX} placeholder="What the session is asked to do." value={draft.request} onChange={(event) => set({ request: event.target.value })} />
      <TrialPlace projectId={draft.projectId} folder={draft.folder} onPick={set} onFolder={(folder) => set({ folder })} />
      <label className="agp-check">
        Starts from the commit
        <input className="settings-input agp-mono" value={draft.commit} onChange={(event) => set({ commit: event.target.value })} />
      </label>
      <TrialExpectations list={draft.expectations} onChange={(expectations) => set({ expectations })} />
      <span className="agp-dim">Axiboard runs the commands you save here, in a copy of the repository that is removed after.</span>
      <div className="agp-buttons">
        <button type="submit" className="ws-btn ws-btn--sm ws-btn--primary">
          Save case
        </button>
        <button type="button" className="ws-btn ws-btn--sm" onClick={() => editedCase.set(null)}>
          Cancel
        </button>
      </div>
    </form>
  );
}
