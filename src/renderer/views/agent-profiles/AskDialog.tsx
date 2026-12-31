// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Ask dialog: the agent, with its actions and the ready questions as buttons that fill the question; the question;
// the selected text with its secrets masked by main, which the user can edit; where the text goes; and how the agent's
// session starts. The start is checked as every start of an agent is (start-checks.ts).
import { useLayoutEffect, useRef } from 'react';
import type { ReactElement } from 'react';
import type { AgentProfileRow } from '../../../../shared/src/agent-profile';
import { destinationNote } from '../../../../shared/src/agents-ask-model';
import type { Experience } from '../checks/experience';
import { useGlobalEvent } from '../sidebar/owner-document';
import type { AskDialogRequest } from './ask-dialog';
import { AboutField, AgentHead, Choices, QuickQuestions, QuotedField } from './ask-fields';
import { useAskForm, type AskForm } from './ask-form';

interface Props {
  agents: readonly AgentProfileRow[];
  request: AskDialogRequest;
  onClose: () => void;
  /** How many sessions of each agent changed the files of the session asked from. */
  experience?: Experience;
}

function Foot({ form, onClose }: Readonly<{ form: AskForm; onClose: () => void }>): ReactElement {
  return (
    <>
      <div className="session-config-error" role="alert" hidden={!form.error}>
        {form.error}
      </div>
      <div className="new-session-actions">
        <button type="button" className="new-session-cancel-btn" onClick={onClose}>
          Cancel
        </button>
        {form.canSplit ? (
          <select className="settings-select" aria-label="Where the session opens" value={form.isSplit ? 'split' : 'here'} onChange={(event) => form.setSplit(event.target.value === 'split')}>
            <option value="split">Open in a split</option>
            <option value="here">Open here</option>
          </select>
        ) : null}
        <button type="button" className="new-session-start-btn" disabled={!form.canAsk} onClick={() => void form.submit()}>
          Ask
        </button>
      </div>
    </>
  );
}

/** Escape closes it and Cmd or Ctrl with Enter asks, but not while a start is being checked or made. */
function useKeys(form: AskForm, onClose: () => void): void {
  const latest = useRef({ form, onClose });
  latest.current = { form, onClose };
  useGlobalEvent('document', 'keydown', (event: KeyboardEvent) => {
    const { form: now, onClose: close } = latest.current;
    if (now.isBusy) return;
    if (event.key === 'Escape') close();
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && now.canAsk) void now.submit();
  });
}

export function AskDialog({ agents, request, onClose, experience = {} }: Readonly<Props>): ReactElement {
  const form = useAskForm(agents, request, onClose);
  const question = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    question.current?.focus();
  }, []);
  useKeys(form, onClose);
  return (
    <div className="new-session-overlay">
      <div className="new-session-dialog agp-askdlg" role="dialog" aria-modal="true" aria-label={`Ask ${form.agent.name}`}>
        <h3>Ask {form.agent.name}</h3>
        <AgentHead agents={agents} agent={form.agent} experience={experience} onPick={form.pickAgent} />
        <QuickQuestions form={form} />
        <label className="settings-label" htmlFor="agp-ask-question">
          Your question
        </label>
        <textarea ref={question} id="agp-ask-question" className="settings-input agp-ask-text" rows={3} value={form.question} onChange={(event) => form.setQuestion(event.target.value)} />
        {request.selection ? <QuotedField form={form} /> : <AboutField form={form} />}
        <Choices form={form} />
        {form.preview ? <div className="agp-ask-note">{destinationNote(form.preview.provider, form.preview.fromProvider)}</div> : null}
        <Foot form={form} onClose={onClose} />
      </div>
    </div>
  );
}
