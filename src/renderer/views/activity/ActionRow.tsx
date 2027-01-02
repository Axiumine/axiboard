// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One action in a list: its hour, the tool, what it was aimed at (one line, the whole text in the tooltip and one press from the
// clipboard), the way to where it happened in the conversation, how it ended and how long it took.
import type { ReactElement } from 'react';
import { UNTYPED_NAME, formatDuration, formatSize, shortTarget, toolLabel } from '../../../../shared/src/activity-text';
import type { ActivityAction } from '../../../../shared/src/activity-types';
import { STATE_MARKS, formatClock, formatWhen } from './format';

export interface ActionRowProps {
  action: ActivityAction;
  /** A list across sessions writes the day with the hour, and says which session it was: its name, and the way into it. */
  session?: { title: string; onOpen: () => void };
  /** Shows it in the conversation; a subagent's has none, as the conversation does not have what it did. */
  onShow?: () => void;
  /** Writes how much it gave back, in the list of the largest outputs. */
  showSize?: boolean;
}

/** The mark of a subagent's action: its type, with its task and model in the tooltip, which says the type whole: the column may cut it. */
function SubagentMark({ agent, subagent }: Readonly<{ agent: string; subagent: ActivityAction['subagent'] }>): ReactElement {
  const { type, task, model } = subagent ?? {};
  const who = type ? `${type} subagent` : 'subagent';
  const told = [`Done by the ${who} ${agent}`, ...(task ? [`Task: ${task}`] : []), ...(model ? [`Model: ${model}`] : [])].join('\n');
  return (
    <span className="ac-sub" title={told}>
      {type ?? UNTYPED_NAME}
    </span>
  );
}

/** A target that is one file's whole path. */
const FILE = /^(?:\/|[A-Za-z]:[\\/])[^\n*?"|<>]*\.[A-Za-z0-9]{1,8}$/;

function OpenTarget({ target }: Readonly<{ target: string }>) {
  if (!FILE.test(target)) return null;
  return (
    <button type="button" className="ws-ghost ws-ghost--sm ac-copy" title="Open the file" onClick={() => void window.api.openFileWindow(target)}>
      Open
    </button>
  );
}

export function ActionRow({ action, session, onShow, showSize }: Readonly<ActionRowProps>): ReactElement {
  const { mark, label } = STATE_MARKS[action.state];
  const copy = (): void => {
    void window.api.writeClipboard(action.target);
  };
  return (
    <li className={`ac-action ac-action--${action.state}`} data-action={action.id}>
      <span className="ac-action-time">{session === undefined ? formatClock(action.at) : formatWhen(action.at)}</span>
      <span className="ac-action-tool" title={action.tool}>
        <span className="ac-action-name">{toolLabel(action.tool)}</span>
        {action.agent === null ? null : <SubagentMark agent={action.agent} subagent={action.subagent} />}
      </span>
      <span className="ac-action-target" title={action.target}>
        {shortTarget(action.target)}
      </span>
      {action.target === '' ? null : (
        <button type="button" className="ws-ghost ws-ghost--sm ac-copy" aria-label="Copy the target" onClick={copy}>
          Copy
        </button>
      )}
      <OpenTarget target={action.target} />
      {onShow === undefined || action.agent !== null ? null : (
        <button type="button" className="ws-ghost ws-ghost--sm ac-copy" title="Show it in the conversation" onClick={onShow}>
          Show
        </button>
      )}
      {session === undefined ? null : (
        <button type="button" className="ac-action-session" title="Open this session" onClick={session.onOpen}>
          {session.title}
        </button>
      )}
      {showSize && action.outputChars !== undefined ? (
        <span className="ac-action-time ac-action-size" title="Output">
          {formatSize(action.outputChars)}
        </span>
      ) : null}
      <span className="ac-action-state" title={label} role="img" aria-label={label}>
        {mark}
      </span>
      <span className="ac-action-time ac-action-duration">{action.durationMs === null ? '' : formatDuration(action.durationMs)}</span>
    </li>
  );
}
