// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The form of a case, new, changed or filled in from work that was turned down. Saving it approves its commands.
import { useRef, useState, type ReactElement } from 'react';
import { TRIAL_NAME_MAX, TRIAL_REQUEST_MAX, type TrialCaseDraft } from '../../../../shared/src/agent-trials';
import { present } from '../../../common/present';
import { confirmOnTarget } from '../../ui/overlay-target';
import { changing } from './agent-changes';
import { TrialExpectations } from './TrialExpectations';
import { TrialPlace } from './TrialPlace';
import { caseOpening, editedCase, isCaseUnsaved } from './trials-reads';

type Change = (change: Partial<TrialCaseDraft>) => void;

async function save(agentId: string, draft: TrialCaseDraft, reload: () => void): Promise<boolean> {
  const opening = caseOpening();
  if (!(await changing(() => window.api.saveAgentTrial(agentId, draft)))) return false;
  // Cancelled while it was saved, and another case opened: that one stays.
  if (caseOpening() === opening) editedCase.set(null);
  reload();
  return true;
}

/** One save at a time: a new case sent twice is kept twice. */
function useSave(agentId: string, reload: () => void) {
  const isSaving = useRef(false);
  const [isBusy, setBusy] = useState(false);
  const submit = async (draft: TrialCaseDraft): Promise<void> => {
    if (isSaving.current) return;
    isSaving.current = true;
    setBusy(true);
    // Saved, the form is gone; refused, it can be sent again.
    if (await save(agentId, draft, reload)) return;
    isSaving.current = false;
    setBusy(false);
  };
  return { isBusy, submit };
}

export function TrialCaseEditor({ agentId, draft, reload }: Readonly<{ agentId: string; draft: TrialCaseDraft; reload: () => void }>): ReactElement {
  // Over the case as it is now: two changes in one go must both stay.
  const set: Change = (change) => {
    const open = present(editedCase.get(), 'the open case');
    editedCase.set({ ...open, draft: { ...open.draft, ...change } });
  };
  const cancel = (): void => {
    if (!isCaseUnsaved() || confirmOnTarget('Discard what you wrote of this case?')) editedCase.set(null);
  };
  const { isBusy, submit } = useSave(agentId, reload);
  return (
    <form
      className="ws-card agp-form"
      onSubmit={(event) => {
        event.preventDefault();
        void submit(draft);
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
        <button type="submit" className="ws-btn ws-btn--sm ws-btn--primary" disabled={isBusy}>
          Save case
        </button>
        <button type="button" className="ws-btn ws-btn--sm" onClick={cancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
