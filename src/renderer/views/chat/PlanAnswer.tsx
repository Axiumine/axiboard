// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The answer to a plan that waits: Approve, or Change plan with what to change.
// Both are typed into the CLI's own prompt, as its first and its last choice.
import { useState } from 'react';
import type { KeyboardEvent } from 'react';
import { APPROVE_PLAN_KEYS, changePlanKeys } from '../../../../shared/src/chat/answer-keys';
import type { TypeAnswer } from './session-keys';

function ChangeField({ onSend, onCancel }: Readonly<{ onSend: (text: string) => void; onCancel: () => void }>) {
  const [text, setText] = useState('');
  const ready = text.trim() !== '';
  // Enter sends and Shift+Enter starts a line, as in the composer.
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    if (ready) onSend(text);
  };
  return (
    <>
      <textarea autoFocus rows={3} className="chat-answer-field" placeholder="Tell Claude what to change" aria-label="What to change in the plan" value={text} onChange={(event) => setText(event.target.value)} onKeyDown={onKeyDown} />
      <div className="chat-plan-actions">
        <button type="button" className="chat-btn chat-btn-primary" disabled={!ready} onClick={() => onSend(text)}>
          Send changes
        </button>
        <button type="button" className="chat-btn" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </>
  );
}

export function PlanAnswer({ type }: Readonly<{ type: TypeAnswer }>) {
  const [step, setStep] = useState<'choose' | 'change' | 'sent'>('choose');
  const send = (keys: string[]) => {
    setStep('sent');
    type(keys);
  };
  if (step === 'change') return <ChangeField onSend={(text) => send(changePlanKeys(text))} onCancel={() => setStep('choose')} />;
  const sent = step === 'sent';
  return (
    <div className="chat-plan-actions">
      <button type="button" className="chat-btn chat-btn-primary" disabled={sent} title="The first choice in the terminal: Claude starts and does not ask for each edit" onClick={() => send(APPROVE_PLAN_KEYS)}>
        {sent ? 'Sent' : 'Approve'}
      </button>
      {sent ? null : (
        <button type="button" className="chat-btn" onClick={() => setStep('change')}>
          Change plan
        </button>
      )}
    </div>
  );
}
