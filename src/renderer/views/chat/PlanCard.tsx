// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The plan the assistant put up for approval at the end of plan mode: its
// title, where it is saved, and two ways to read it: Open plan (the file, in the
// editor) and Read here (the plan as it was put up). While it waits it is
// approved, or sent back with what to change, right here (PlanAnswer).
import { useContext } from 'react';
import type { ToolItem } from '../../../../shared/src/chat/chat-groups';
import { homeShort } from '../../../../shared/src/chat/file-refs';
import type { PlanRef } from '../../../../shared/src/chat/file-refs';
import { ChatMarkdown } from './ChatMarkdown';
import { foldAttributes, useFold } from './fold';
import { CopyButton } from './CopyButton';
import { openFileRef } from './open-file';
import { PlanAnswer } from './PlanAnswer';
import { SessionKeysContext } from './session-keys';
import type { TypeAnswer } from './session-keys';

type Status = { label: string; tone: 'waiting' | 'approved' | 'rejected' };

function statusOf(tool: ToolItem, waiting: boolean): Status | null {
  if (tool.result === undefined) return waiting ? { label: 'Waiting for your approval', tone: 'waiting' } : null;
  if (tool.error) return { label: 'Not approved', tone: 'rejected' };
  return { label: 'Approved', tone: 'approved' };
}

/** What types the answer, when the plan waits in the CLI's prompt. */
function useAnswer(next: boolean, status: Status | null): TypeAnswer | null {
  const type = useContext(SessionKeysContext);
  return next && status?.tone === 'waiting' ? type : null;
}

type PlanCardProps = Readonly<{
  tool: ToolItem;
  plan: PlanRef;
  /** The session waits for an answer: the plan has none yet. */
  waiting: boolean;
  /** It is what the CLI's prompt shows: the card can answer it. */
  next?: boolean;
  sessionId: string | null;
}>;

export function PlanCard({ tool, plan, waiting, next = false, sessionId }: PlanCardProps) {
  const [reading, toggleReading] = useFold(plan.text ? tool.id : undefined);
  const { file } = plan;
  const status = statusOf(tool, waiting);
  const answers = useAnswer(next, status);
  return (
    <div className="chat-plan" {...foldAttributes(plan.text ? tool.id : undefined, reading)}>
      <div className="chat-plan-head">
        <span className="chat-plan-label">Plan</span>
        {status ? <span className={'chat-plan-status chat-plan-' + status.tone}>{status.label}</span> : null}
      </div>
      <div className="chat-plan-title">{plan.title}</div>
      {plan.file ? (
        <div className="chat-plan-file" title={plan.file}>
          {homeShort(plan.file)}
        </div>
      ) : null}
      {reading ? (
        <div className="chat-plan-body" data-find-content={tool.id}>
          <ChatMarkdown text={plan.text} sessionId={sessionId} />
        </div>
      ) : null}
      <div className="chat-plan-actions">
        {file && sessionId ? (
          <button
            type="button"
            className={answers ? 'chat-btn' : 'chat-btn chat-btn-primary'}
            onClick={(event) => {
              void openFileRef(sessionId, file, { x: event.clientX, y: event.clientY });
            }}
          >
            Open plan
          </button>
        ) : null}
        {plan.text ? (
          <button type="button" className="chat-btn" aria-expanded={reading} onClick={toggleReading}>
            {reading ? 'Hide' : 'Read here'}
          </button>
        ) : null}
        {plan.text ? <CopyButton text={plan.text} /> : null}
      </div>
      {answers ? <PlanAnswer type={answers} /> : null}
    </div>
  );
}
