// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What came of a question about an agent: the proposals that now wait, a skill to correct, or the changes of a tidier
// memory, one at a time. There is no way to accept them all at once.
import { useState } from 'react';
import type { ReactElement } from 'react';
import type { AgentSkillDraft } from '../../../../shared/src/agent-knowledge';
import type { AgentLearnResult } from '../../../common/ipc/agents-learn-api';
import { changing } from './agent-changes';
import { SkillEditor } from './SkillsTab-editor';
import { Warnings } from './SkillsTab-warnings';

type Result<Kind> = Extract<AgentLearnResult, { kind: Kind }>;

export function ProposalsResult({ result, onReview }: Readonly<{ result: Result<'proposals'>; onReview: ((tab: string) => void) | null }>): ReactElement {
  const { items, skipped } = result;
  const tabs = [...new Set(items.map((item) => (item.type === 'skill' ? 'skills' : 'memory')))];
  return (
    <>
      <p>{items.length ? 'These wait for your yes with the proposals of the agent. Nothing is used until you accept it.' : 'Nothing new to keep was found.'}</p>
      {items.map((item) => (
        <div key={`${item.type}\n${item.title}`} className="agp-learn-item">
          <span>{item.type === 'skill' ? `Skill: ${item.title}` : item.title}</span>
          <q className="agp-dim">{item.quote}</q>
        </div>
      ))}
      {skipped ? <p className="agp-dim">{skipped} left out: known already, or with no passage of the text behind it.</p> : null}
      <div className="agp-form-row">
        <span className="ws-flex" />
        {onReview
          ? tabs.map((tab) => (
              <button key={tab} type="button" className="ws-btn ws-btn--sm" onClick={() => onReview(tab)}>
                Review in {tab === 'skills' ? 'Skills' : 'Memory'}
              </button>
            ))
          : null}
      </div>
    </>
  );
}

/** The editor closes the dialog once the skill is saved, and on its Cancel after asking about what was written. */
export function SkillResult({ result, onClose }: Readonly<{ result: Result<'skill'>; onClose: () => void }>): ReactElement {
  const save = async (draft: AgentSkillDraft): Promise<boolean> => !!(await changing(() => window.api.saveAgentSkill(result.profileId, draft)));
  return (
    <>
      <Warnings warnings={result.warnings} />
      <SkillEditor start={result.draft} taken={[]} onSave={save} onClose={onClose} />
    </>
  );
}

export function TidyResult({ result, onApply }: Readonly<{ result: Result<'tidy'>; onApply: (index: number) => Promise<boolean> }>): ReactElement {
  const [index, setIndex] = useState(0);
  const [isBusy, setBusy] = useState(false);
  const change = result.changes[index];
  if (!change) return <p>{result.changes.length ? 'No change is left to look at.' : 'Nothing to tidy was found.'}</p>;
  const accept = async (): Promise<void> => {
    setBusy(true);
    const isDone = await onApply(index);
    setBusy(false);
    if (isDone) setIndex(index + 1);
  };
  return (
    <>
      <p>
        Change {index + 1} of {result.changes.length}: {change.type === 'merge' ? 'merge' : 'remove'}. {change.reason}
      </p>
      <div className="agp-change" role="group" aria-label="Proposed change">
        {change.before.map((entry) => (
          <del key={entry.id}>{entry.text}</del>
        ))}
        {change.text ? <ins>{change.text}</ins> : null}
      </div>
      <div className="agp-form-row">
        <span className="ws-flex" />
        <button type="button" className="ws-btn ws-btn--sm agp-learn-skip" disabled={isBusy} onClick={() => setIndex(index + 1)}>
          Skip
        </button>
        <button type="button" className="ws-btn ws-btn--sm ws-btn--primary agp-accept" disabled={isBusy} onClick={() => void accept()}>
          Accept
        </button>
      </div>
    </>
  );
}
