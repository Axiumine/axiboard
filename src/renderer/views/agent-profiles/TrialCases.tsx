// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The cases of an agent: five at most.
import type { ReactElement } from 'react';
import { TRIAL_CASES_MAX, type TrialCase } from '../../../../shared/src/agent-trials';
import { confirmOnTarget } from '../../ui/overlay-target';
import { changing } from './agent-changes';
import { BLANK_CASE, editedCase } from './trials-reads';

function CaseLine({ agentId, one, reload }: Readonly<{ agentId: string; one: TrialCase; reload: () => void }>): ReactElement {
  const remove = (): void => {
    if (!confirmOnTarget(`Delete the case “${one.name}”?`)) return;
    void changing(() => window.api.removeAgentTrial(one.id)).then(reload);
  };
  return (
    <div className="ws-card-row agp-line" data-trial-case={one.id}>
      <span className="agp-line-text">
        <span className="ws-card-strong">{one.name}</span>
        <span className="agp-dim">
          from {one.commit.slice(0, 8)} · {one.expectations.length === 1 ? '1 check' : `${one.expectations.length} checks`}
        </span>
      </span>
      <button type="button" className="ws-btn ws-btn--sm" onClick={() => editedCase.set({ agentId, draft: one })}>
        Edit
      </button>
      <button type="button" className="ws-btn ws-btn--sm" onClick={remove}>
        Delete
      </button>
    </div>
  );
}

export function TrialCases({ agentId, cases, reload }: Readonly<{ agentId: string; cases: readonly TrialCase[]; reload: () => void }>): ReactElement {
  return (
    <div className="ws-card">
      <div className="ws-card-h">
        <span className="ws-card-title">Cases</span>
        <span className="ws-card-meta">
          {cases.length} of {TRIAL_CASES_MAX}
        </span>
      </div>
      {cases.length ? null : <div className="ws-card-text agp-dim">A case is a request, the commit it starts from and what must be true at the end. A few real ones are enough.</div>}
      {cases.map((one) => (
        <CaseLine key={one.id} agentId={agentId} one={one} reload={reload} />
      ))}
      {cases.length < TRIAL_CASES_MAX ? (
        <div className="ws-card-row agp-buttons">
          <button type="button" className="ws-btn ws-btn--sm" onClick={() => editedCase.set({ agentId, draft: BLANK_CASE })}>
            New case
          </button>
        </div>
      ) : null}
    </div>
  );
}
