// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One thing that waits: what it is, what it asks, the whole command of a permission, and the buttons that answer it.
import { useState, type MouseEvent, type ReactElement } from 'react';
import type { EveryNeed } from '../../../../shared/src/overview/everywhere';
import { needSub, onlyTerminal, permissionOf, yesFirst } from '../../../../shared/src/overview/need-words';
import type { RowButton } from '../../../../shared/src/overview/types';
import { ICONS } from '../../ui/icons';
import { Icon } from '../../ui/Icon';
import { answerNeed } from './answer-need';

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
  const call = permissionOf(row);
  const terminal = onlyTerminal(row);
  const open = row.open;
  const words = (
    <>
      <span className="need-text">{row.text}</span>
      <span className="need-sub">{needSub(need)}</span>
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
      {call ? <code className="need-command">{call.text}</code> : null}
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
