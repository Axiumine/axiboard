// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One thing that waits: what it is, what it asks, the whole command of a permission, and the buttons that answer it.
import { useState, type MouseEvent, type ReactElement } from 'react';
import type { EveryNeed } from '../../../../shared/src/overview/everywhere';
import type { Row, RowButton } from '../../../../shared/src/overview/types';
import { ICONS } from '../../ui/icons';
import { Icon } from '../../ui/Icon';
import { answerNeed } from './answer-need';

/** A permission with its call: its row's detail is “Tool: what for”, the latter shown whole. */
function commandOf(row: Row): { tool: string; command: string } | null {
  if (!row.buttons?.some(({ action }) => action.op === 'answer-permission')) return null;
  const detail = row.detail ?? '';
  const at = detail.indexOf(': ');
  return { tool: detail.slice(0, at), command: detail.slice(at + 2) };
}

/** What a session asks to do. */
const asksFor = (tool: string): string => (tool === 'Bash' ? 'wants to run' : `wants to use ${tool}`);

/** What the card says under its title. */
function subOf(need: EveryNeed, call: ReturnType<typeof commandOf>): string {
  const asks = call ? asksFor(call.tool) : [need.row.detail, need.row.state].filter(Boolean).join(' · ');
  return [need.project, asks].filter(Boolean).join(' · ');
}

/** The yes stands first in the narrow card, under the start of the command. */
const yesFirst = (buttons: readonly RowButton[]): RowButton[] => [...buttons].sort((a, b) => Number(b.label === 'Allow') - Number(a.label === 'Allow'));

/** It cannot be answered here: the session's terminal is where it is. */
const onlyTerminal = (row: Row): boolean => !commandOf(row) && /^(permission|attention):/.test(row.key);

interface ButtonProps {
  need: EveryNeed;
  button: RowButton;
  settled: boolean;
  isIcon: boolean;
}

function NeedButton({ need, button, settled, isIcon }: Readonly<ButtonProps>): ReactElement {
  const [busy, setBusy] = useState(false);
  const { label, action, confirm } = button;
  const press = (event: MouseEvent<HTMLButtonElement>): void => {
    setBusy(true);
    void answerNeed(need, action, { anchor: event.currentTarget, confirm }).finally(() => setBusy(false));
  };
  // A yes waits a moment when the list has just moved: what is under the pointer may have just got there.
  const held = busy || (label === 'Allow' && !settled);
  return isIcon ? (
    <button type="button" className="need-btn need-btn--icon" title="Open terminal" aria-label={`Open terminal: ${need.row.text}`} disabled={held} onClick={press}>
      <Icon svg={ICONS.terminal(14)} />
    </button>
  ) : (
    <button type="button" className={label === 'Allow' ? 'need-btn need-btn--yes' : 'need-btn'} aria-label={`${label}: ${need.row.text}`} disabled={held} onClick={press}>
      {label}
    </button>
  );
}

export function NeedCard({ need, settled }: Readonly<{ need: EveryNeed; settled: boolean }>): ReactElement {
  const { row } = need;
  const call = commandOf(row);
  const terminal = onlyTerminal(row);
  const open = row.open;
  const words = (
    <>
      <span className="need-text">{row.text}</span>
      <span className="need-sub">{subOf(need, call)}</span>
    </>
  );
  return (
    <li className={terminal ? 'need need--terminal' : 'need'}>
      <span className="need-dot" aria-hidden="true" />
      {open ? (
        <button type="button" className="need-words" title={row.text} onClick={(e) => void answerNeed(need, open, { anchor: e.currentTarget })}>
          {words}
        </button>
      ) : (
        <span className="need-words">{words}</span>
      )}
      {call ? <code className="need-command">{call.command}</code> : null}
      {row.buttons?.length ? (
        <div className="need-buttons">
          {yesFirst(row.buttons).map((button) => (
            <NeedButton key={button.label} need={need} button={button} settled={settled} isIcon={terminal} />
          ))}
        </div>
      ) : null}
    </li>
  );
}
