// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The "Prompts" panel: the user's requests read so far, oldest first, and, when
// older messages are left, a line that says so with the ways to load them.
import { useEffect, useRef } from 'react';
import type { KeyboardEvent } from 'react';
import { timeLabel } from '../../../../shared/src/chat/chat-groups';
import { Popover } from '../../ui/Popover';
import { LoadEarlier } from './LoadEarlier';
import type { Prompt } from '../../../../shared/src/chat/prompts';

type PromptListProps = Readonly<{
  anchor: HTMLElement;
  prompts: Prompt[];
  earlier: number;
  loadingEarlier: boolean;
  onLoadEarlier: ((count: number) => void) | undefined;
  onPick: (id: string) => void;
  onClose: () => void;
}>;

const MOVES: Readonly<Partial<Record<string, (at: number, count: number) => number>>> = {
  ArrowDown: (at, count) => (at + 1) % count,
  ArrowUp: (at, count) => (at < 1 ? count : at) - 1,
  Home: () => 0,
  End: (_at, count) => count - 1,
};

/** Whether this Tab takes the focus past the first or the last button of the panel. */
function tabsOut(event: KeyboardEvent<HTMLDivElement>): boolean {
  const stops = [...event.currentTarget.querySelectorAll('button:not(:disabled)')];
  const at = stops.findIndex((stop) => stop === event.target);
  return event.shiftKey ? at < 1 : at === stops.length - 1;
}

/** The focus starts on the newest request, and comes back to it when what had it is gone (the Load buttons). */
function useListFocus(loadingEarlier: boolean) {
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = list.current;
    if (!el || el.contains(el.ownerDocument.activeElement)) return;
    const newest = [...el.querySelectorAll<HTMLElement>('.chat-prompt')].at(-1);
    (newest ?? el).focus();
  }, [loadingEarlier]);
  return list;
}

/** The keys of the panel: the arrows, Home and End move between the requests; Escape and Tab past an end leave. */
function onListKey(event: KeyboardEvent<HTMLDivElement>, leave: () => void): void {
  // Tab out of the panel closes it; the focus goes on from its button.
  if (event.key === 'Tab') {
    if (tabsOut(event)) leave();
    return;
  }
  const move = MOVES[event.key];
  if (event.key !== 'Escape' && !move) return;
  event.preventDefault();
  event.stopPropagation();
  if (!move) {
    leave();
    return;
  }
  const rows = [...event.currentTarget.querySelectorAll<HTMLElement>('.chat-prompt')];
  const at = rows.findIndex((row) => row === event.currentTarget.ownerDocument.activeElement);
  rows.at(move(at, rows.length))?.focus();
}

export function PromptList({ anchor, prompts, earlier, loadingEarlier, onLoadEarlier, onPick, onClose }: PromptListProps) {
  const list = useListFocus(loadingEarlier);
  /** Closed from the keyboard or by a choice: the focus goes back to its button. */
  const leave = (): void => {
    onClose();
    anchor.focus({ preventScroll: true });
  };
  const now = Date.now();
  return (
    <Popover className="chat-prompts" anchor={anchor} onClose={onClose} closeOnEscape>
      <div className="chat-prompts-list" role="dialog" aria-label="Prompts" tabIndex={-1} ref={list} onKeyDown={(event) => onListKey(event, leave)}>
        {earlier > 0 ? (
          <div className="chat-prompts-missing">
            <div>This list is not complete: older prompts may be in messages not loaded yet.</div>
            {onLoadEarlier ? <LoadEarlier earlier={earlier} loading={loadingEarlier} onLoad={onLoadEarlier} /> : null}
          </div>
        ) : null}
        {prompts.length ? (
          prompts.map((prompt) => (
            <button
              key={prompt.id}
              type="button"
              className="chat-prompt"
              title={prompt.label}
              onClick={() => {
                onPick(prompt.id);
                leave();
              }}
            >
              <span className="chat-prompt-text">{prompt.label}</span>
              {prompt.time === undefined ? null : <span className="chat-faint">{timeLabel(prompt.time, now)}</span>}
            </button>
          ))
        ) : (
          <div className="chat-prompts-none">No prompts in the messages loaded.</div>
        )}
      </div>
    </Popover>
  );
}
