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
import type { KeyboardEvent, RefObject } from 'react';
import { Icon } from '../Icon';
import { findCountText } from './find-controller';
import type { FindController, FindState } from './find-controller';
import type { FindOption } from './find-engine';
import { FIND_OPTION_ICONS } from './find-icons';
import { nodeOf } from '../event-target';

const isMacPlatform = () => typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

const OPTIONS: { option: FindOption; label: string; mac: string; other: string }[] = [
  { option: 'matchCase', label: 'Match Case', mac: '⌥⌘C', other: 'Alt+C' },
  { option: 'wholeWord', label: 'Match Whole Word', mac: '⌥⌘W', other: 'Alt+W' },
  { option: 'isRegex', label: 'Use Regular Expression', mac: '⌥⌘R', other: 'Alt+R' },
];

const OPTION_KEYS: Record<string, FindOption> = { KeyC: 'matchCase', KeyW: 'wholeWord', KeyR: 'isRegex' };

/** Alt+C, Alt+W and Alt+R (⌥⌘C… on macOS) take this chord. */
const isOptionChord = (e: KeyboardEvent, mac: boolean) => (mac ? e.altKey && e.metaKey && !e.ctrlKey : e.altKey && !e.ctrlKey && !e.metaKey);

/** F3, and on macOS Cmd+G: the next match, or with Shift the previous one. */
const isStepKey = (e: KeyboardEvent, mac: boolean) => (mac && e.metaKey && !e.ctrlKey && !e.altKey && e.code === 'KeyG') || e.key === 'F3';

/** Cmd+F (Ctrl+F elsewhere): the field takes the focus. */
const isFocusKey = (e: KeyboardEvent, mac: boolean) => (mac ? e.metaKey : e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'f';

/** A key anywhere on the bar; false when it is not one of the bar's. */
function runBarKey(e: KeyboardEvent, controller: FindController, mac: boolean): boolean {
  const optKey = isOptionChord(e, mac);
  const option = OPTION_KEYS[e.code];
  if (e.key === 'Escape') controller.close();
  else if (optKey && option) controller.toggle(option);
  else if (isStepKey(e, mac)) controller.step(e.shiftKey ? -1 : 1);
  else if (isFocusKey(e, mac)) controller.focus();
  else return false;
  return true;
}

/** A key of the field alone: Enter, and Up and Down for the history. */
function runFieldKey(e: KeyboardEvent, controller: FindController): boolean {
  if (e.altKey || e.ctrlKey || e.metaKey) return false;
  if (e.key === 'Enter') controller.step(e.shiftKey ? -1 : 1);
  else if (e.key === 'ArrowUp' && !e.shiftKey) controller.browseHistory(-1);
  else if (e.key === 'ArrowDown' && !e.shiftKey) controller.browseHistory(1);
  else return false;
  return true;
}

/** Match Case, Match Whole Word and Use Regular Expression. */
function OptionButtons({ controller, options, mac }: Readonly<{ controller: FindController; options: Readonly<Record<FindOption, boolean>>; mac: boolean }>) {
  return OPTIONS.map(({ option, label: name, mac: macKeys, other }) => (
    <button
      key={option}
      type="button"
      className={'cm-find-opt' + (options[option] ? ' on' : '')}
      data-opt={option}
      title={`${name} (${mac ? macKeys : other})`}
      aria-label={name}
      aria-pressed={options[option]}
      // The focus stays in the field, as in VS Code.
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => controller.toggle(option)}
    >
      <Icon svg={FIND_OPTION_ICONS[option]} />
    </button>
  ));
}

/** The field of what to find. */
function FindField({
  inputRef,
  controller,
  state,
  label,
}: Readonly<{
  inputRef: RefObject<HTMLInputElement | null>;
  controller: FindController;
  state: FindState;
  label: string;
}>) {
  return <input ref={inputRef} type="text" className="terminal-search-input cm-find-input" placeholder="Find" aria-label={label} aria-invalid={state.error ? true : undefined} title="Find (↑↓ for history)" spellCheck={false} autoComplete="off" value={state.query} onChange={(e) => controller.setQuery(e.target.value)} />;
}

/** Previous Match, Next Match and Close. */
function BarButtons({ controller, mac }: Readonly<{ controller: FindController; mac: boolean }>) {
  const hint = (m: string, o: string) => (mac ? m : o);
  return (
    <>
      <button type="button" className="terminal-search-prev" title={`Previous Match (Shift+Enter, ${hint('⇧⌘G', 'Shift+F3')})`} aria-label="Previous Match" onMouseDown={(e) => e.preventDefault()} onClick={() => controller.step(-1)}>
        {'▲'}
      </button>
      <button type="button" className="terminal-search-next" title={`Next Match (Enter, ${hint('⌘G', 'F3')})`} aria-label="Next Match" onMouseDown={(e) => e.preventDefault()} onClick={() => controller.step(1)}>
        {'▼'}
      </button>
      <button type="button" className="terminal-search-close" title="Close (Escape)" aria-label="Close" onClick={() => controller.close()}>
        {'×'}
      </button>
    </>
  );
}

/** The bar's classes: its own, where it sits, and that the text to look for is no expression. */
function barClasses(className: string | undefined, { error }: ReturnType<FindController['getState']>): string {
  const classes = ['terminal-search-bar', 'cm-find-bar', 'find-widget'];
  if (className) classes.push(className);
  if (error) classes.push('is-invalid');
  return classes.join(' ');
}

export function FindWidget({
  controller,
  className,
  label = 'Find',
}: Readonly<{
  controller: FindController;
  /** Added to the bar's classes (where it sits). */
  className?: string;
  /** The field's accessible name. */
  label?: string;
}>) {
  const state = useSyncExternalStore(controller.subscribe, controller.getState);
  const input = useRef<HTMLInputElement>(null);
  const mac = isMacPlatform();

  // Opening the bar, or Cmd+F again, puts the focus in the field with its text selected.
  useEffect(() => {
    if (!state.focusToken || !state.shown) return;
    input.current?.focus();
    input.current?.select();
  }, [state.focusToken, state.shown]);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    // The key bubbles from the field: the target is not always the bar, as the event's type says.
    const inField = nodeOf(e.target) === input.current;
    if (!runBarKey(e, controller, mac) && !(inField && runFieldKey(e, controller))) return;
    e.preventDefault();
    e.stopPropagation();
  };

  return (
    <div className={barClasses(className, state)} style={{ display: state.shown ? 'flex' : 'none' }} onKeyDown={onKeyDown}>
      <div className="cm-find-rows">
        <div className="cm-find-row">
          <span className="cm-find-box">
            <FindField inputRef={input} controller={controller} state={state} label={label} />
            <OptionButtons controller={controller} options={state.options} mac={mac} />
          </span>
          <span className="terminal-search-count" aria-live="polite" title={state.error || undefined}>
            {findCountText(state)}
          </span>
          <BarButtons controller={controller} mac={mac} />
        </div>
      </div>
    </div>
  );
}
