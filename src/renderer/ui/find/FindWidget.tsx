// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A find bar as VS Code's find widget, without Replace: the query, a button for
// each of Match Case, Match Whole Word and Use Regular Expression, the count,
// the previous and next match, and close. The editor's find bar markup and
// classes (editor/find.ts), so it looks the same; its state is a
// FindController's.
//
// Keys, on the bar: Enter / Shift+Enter, F3 / Shift+F3 (and on macOS Cmd+G /
// Shift+Cmd+G) the next and previous match; Escape closes; ⌥⌘C, ⌥⌘W, ⌥⌘R
// (Alt+C, Alt+W, Alt+R elsewhere) the options; Up and Down the history;
// Cmd/Ctrl+F selects what is typed.
import { useEffect, useRef, useSyncExternalStore } from 'react';
import type { KeyboardEvent } from 'react';
import { Icon } from '../Icon';
import { findCountText } from './find-controller';
import type { FindController } from './find-controller';
import type { FindOption } from './find-engine';
import { FIND_OPTION_ICONS } from './find-icons';

const isMacPlatform = () => typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

const OPTIONS: { option: FindOption; label: string; mac: string; other: string }[] = [
  { option: 'matchCase', label: 'Match Case', mac: '⌥⌘C', other: 'Alt+C' },
  { option: 'wholeWord', label: 'Match Whole Word', mac: '⌥⌘W', other: 'Alt+W' },
  { option: 'isRegex', label: 'Use Regular Expression', mac: '⌥⌘R', other: 'Alt+R' },
];

const OPTION_KEYS: Record<string, FindOption> = { KeyC: 'matchCase', KeyW: 'wholeWord', KeyR: 'isRegex' };

export function FindWidget({ controller, className, label = 'Find' }: {
  controller: FindController;
  /** Added to the bar's classes (where it sits). */
  className?: string;
  /** The field's accessible name. */
  label?: string;
}) {
  const state = useSyncExternalStore(controller.subscribe, controller.getState);
  const input = useRef<HTMLInputElement>(null);
  const mac = isMacPlatform();
  const hint = (m: string, o: string) => (mac ? m : o);

  // Opening the bar, or Cmd+F again, puts the focus in the field with its text selected.
  useEffect(() => {
    if (!state.focusToken || !state.shown) return;
    input.current?.focus();
    input.current?.select();
  }, [state.focusToken, state.shown]);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const mod = mac ? e.metaKey : e.ctrlKey;
    const optKey = mac ? (e.altKey && e.metaKey && !e.ctrlKey) : (e.altKey && !e.ctrlKey && !e.metaKey);
    const inField = e.target === input.current;
    let handled = true;
    if (e.key === 'Escape') controller.close();
    else if (optKey && OPTION_KEYS[e.code]) controller.toggle(OPTION_KEYS[e.code]);
    else if (mac && e.metaKey && !e.ctrlKey && !e.altKey && e.code === 'KeyG') controller.step(e.shiftKey ? -1 : 1);
    else if (e.key === 'F3') controller.step(e.shiftKey ? -1 : 1);
    else if (mod && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'f') controller.focus();
    else if (inField && e.key === 'Enter' && !e.altKey && !e.ctrlKey && !e.metaKey) controller.step(e.shiftKey ? -1 : 1);
    else if (inField && e.key === 'ArrowUp' && !e.shiftKey && !e.altKey && !e.metaKey && !e.ctrlKey) controller.browseHistory(-1);
    else if (inField && e.key === 'ArrowDown' && !e.shiftKey && !e.altKey && !e.metaKey && !e.ctrlKey) controller.browseHistory(1);
    else handled = false;
    if (!handled) return;
    e.preventDefault();
    e.stopPropagation();
  };

  const classes = ['terminal-search-bar', 'cm-find-bar', 'find-widget'];
  if (className) classes.push(className);
  if (state.error) classes.push('is-invalid');

  return (
    <div className={classes.join(' ')} style={{ display: state.shown ? 'flex' : 'none' }} onKeyDown={onKeyDown}>
      <div className="cm-find-rows">
        <div className="cm-find-row">
          <span className="cm-find-box">
            <input
              ref={input}
              type="text"
              className="terminal-search-input cm-find-input"
              placeholder="Find"
              aria-label={label}
              aria-invalid={state.error ? true : undefined}
              title="Find (↑↓ for history)"
              spellCheck={false}
              autoComplete="off"
              value={state.query}
              onChange={(e) => controller.setQuery(e.target.value)}
            />
            {OPTIONS.map(({ option, label: name, mac: m, other }) => (
              <button
                key={option}
                type="button"
                className={'cm-find-opt' + (state.options[option] ? ' on' : '')}
                data-opt={option}
                title={`${name} (${hint(m, other)})`}
                aria-label={name}
                aria-pressed={state.options[option]}
                // The focus stays in the field, as in VS Code.
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => controller.toggle(option)}
              >
                <Icon svg={FIND_OPTION_ICONS[option]} />
              </button>
            ))}
          </span>
          <span className="terminal-search-count" aria-live="polite" title={state.error || undefined}>{findCountText(state)}</span>
          <button type="button" className="terminal-search-prev" title={`Previous Match (Shift+Enter, ${hint('⇧⌘G', 'Shift+F3')})`} aria-label="Previous Match" onMouseDown={(e) => e.preventDefault()} onClick={() => controller.step(-1)}>{'▲'}</button>
          <button type="button" className="terminal-search-next" title={`Next Match (Enter, ${hint('⌘G', 'F3')})`} aria-label="Next Match" onMouseDown={(e) => e.preventDefault()} onClick={() => controller.step(1)}>{'▼'}</button>
          <button type="button" className="terminal-search-close" title="Close (Escape)" aria-label="Close" onClick={() => controller.close()}>{'×'}</button>
        </div>
      </div>
    </div>
  );
}
