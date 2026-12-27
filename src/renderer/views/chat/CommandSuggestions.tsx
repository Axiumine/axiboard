// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The commands that complete what is typed, above the Chat's box
// (useCommandSuggestions.ts holds which one is active).
import { useLayoutEffect, useRef } from 'react';
import type { CommandDoc } from '../../../../shared/src/command-catalog-model';

export const SUGGESTIONS_ID = 'chat-suggestions';
export const suggestionId = (index: number): string => `${SUGGESTIONS_ID}-${index}`;

function Option({ entry, index, active, onPick }: Readonly<{ entry: CommandDoc; index: number; active: boolean; onPick: (entry: CommandDoc) => void }>) {
  const el = useRef<HTMLButtonElement>(null);
  // The arrows may leave the part of the list in view.
  useLayoutEffect(() => {
    const option = el.current;
    if (active && option && 'scrollIntoView' in option) option.scrollIntoView({ block: 'nearest' });
  }, [active]);
  return (
    <button
      type="button"
      ref={el}
      id={suggestionId(index)}
      className="chat-suggestion"
      role="option"
      aria-selected={active}
      tabIndex={-1}
      // The field keeps the focus: the list closes when it loses it.
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => onPick(entry)}
    >
      <span className="chat-suggestion-command">{entry.command}</span>
      {entry.inputArgs ? <span className="chat-suggestion-args">{entry.inputArgs}</span> : null}
      <span className="chat-suggestion-desc">{entry.description}</span>
    </button>
  );
}

export function CommandSuggestions({ items, active, onPick }: Readonly<{ items: readonly CommandDoc[]; active: number; onPick: (entry: CommandDoc) => void }>) {
  if (!items.length) return null;
  return (
    <div className="chat-suggestions" id={SUGGESTIONS_ID} role="listbox" aria-label="Matching commands">
      {items.map((entry, index) => (
        <Option key={entry.id} entry={entry} index={index} active={index === active} onPick={onPick} />
      ))}
    </div>
  );
}
