// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Instructions tab: the text the agent's sessions receive, saved with Save, and the history of its versions.
import { useState } from 'react';
import { ExactText, exactTextOf } from './ContextPreview';
import type { KeyboardEvent, ReactElement } from 'react';
import { AGENT_INSTRUCTIONS_MAX, type AgentProfile } from '../../../../shared/src/agent-profile';
import { CLI_GUIDES } from '../../../../shared/src/agents-words-context';
import { useValue } from '../../state/useStore';
import type { AgentTabProps } from './agent-tabs';
import { dropDraft, drafts, saveDraft, setDraft } from './instructions-draft';
import { InstructionsHistory } from './InstructionsHistory';
import { InstructionsProposal } from './InstructionsProposal';
import { changing } from './agent-changes';

interface BarProps {
  agent: AgentProfile;
  isDirty: boolean;
  isHistoryShown: boolean;
  onHistory: () => void;
}

function ExactTextButton({ agentId }: Readonly<{ agentId: string }>): ReactElement {
  const isShown = useValue(exactTextOf) === agentId;
  return (
    <button type="button" className="ws-btn ws-btn--sm agp-see-text" aria-pressed={isShown} onClick={() => exactTextOf.set(isShown ? null : agentId)}>
      See the exact text
    </button>
  );
}

/** The draft waits as a proposal instead of being saved. */
async function tryFirst(agentId: string): Promise<void> {
  const text = drafts.get().get(agentId)?.text;
  if (text !== undefined && (await changing(() => window.api.proposeAgentInstructions(agentId, text)))) dropDraft(agentId);
}

function Bar({ agent, isDirty, isHistoryShown, onHistory }: Readonly<BarProps>): ReactElement {
  return (
    <div className="agp-editor-bar">
      <span className="agp-editor-title">Instructions</span>
      <span className="agp-dim agp-save-state" role="status">
        {isDirty ? 'Unsaved changes' : `Saved · version ${agent.revision}`}
      </span>
      <span className="ws-flex" />
      {isDirty ? (
        <button type="button" className="ws-btn ws-btn--sm agp-discard" onClick={() => dropDraft(agent.id)}>
          Discard
        </button>
      ) : null}
      {isDirty ? (
        <button type="button" className="ws-btn ws-btn--sm agp-try" title="Keeps the text as a proposal: run the trials on it before you accept it" onClick={() => void tryFirst(agent.id)}>
          Try it first
        </button>
      ) : null}
      <button type="button" className="ws-btn ws-btn--sm ws-btn--primary agp-save" disabled={!isDirty} onClick={() => void saveDraft(agent.id)}>
        Save
      </button>
      <button type="button" className="ws-btn ws-btn--sm agp-history-btn" aria-pressed={isHistoryShown} onClick={onHistory}>
        History
      </button>
      <ExactTextButton agentId={agent.id} />
    </div>
  );
}

export function InstructionsTab({ profile, reload }: Readonly<AgentTabProps>): ReactElement {
  const draft = useValue(drafts).get(profile.id);
  const [isHistoryShown, setHistoryShown] = useState(false);
  const shownExact = useValue(exactTextOf);
  const text = draft?.text ?? profile.instructions;
  const isDirty = text !== profile.instructions;
  // Saved from another window, or restored, since this draft was begun.
  const isStale = isDirty && !!draft && draft.base !== profile.instructions;
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key !== 's' || !(event.metaKey || event.ctrlKey)) return;
    event.preventDefault();
    void saveDraft(profile.id);
  };
  return (
    <div className="agp-instructions">
      <div className="agp-editor">
        <Bar agent={profile} isDirty={isDirty} isHistoryShown={isHistoryShown} onHistory={() => setHistoryShown(!isHistoryShown)} />
        <InstructionsProposal agent={profile} />
        {isStale ? (
          <div className="agp-warning" role="alert">
            The saved instructions changed after you began: Save replaces them with yours, Discard shows them.
          </div>
        ) : null}
        <textarea
          className="agp-text"
          aria-label="Instructions"
          spellCheck={false}
          maxLength={AGENT_INSTRUCTIONS_MAX}
          placeholder={`Who this agent is, how it works, what it never does. It is added to what the CLI already reads: ${CLI_GUIDES[profile.cli]} and the project stay as they are.`}
          value={text}
          onChange={(event) => setDraft(profile.id, event.target.value, profile.instructions)}
          onKeyDown={onKeyDown}
        />
        <div className="agp-editor-foot agp-dim">
          {text.length.toLocaleString('en-US')} of {AGENT_INSTRUCTIONS_MAX.toLocaleString('en-US')} characters · used by the sessions started from now on
        </div>
      </div>
      {isHistoryShown ? <InstructionsHistory agent={profile} onRestored={reload} /> : null}
      {shownExact === profile.id ? <ExactText agent={profile} /> : null}
    </div>
  );
}
