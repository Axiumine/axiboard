// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What Axiboard does with the mouse and the keyboard, while it has them. Its
// three buttons are always there, each in its place: reaching for Pause already
// pauses it, and what is then under the pointer must not be Resume. The yes to
// something it asks about is away from them, beside its question.
import * as React from 'react';
import type { ControlAct, ControlAsk, ControlNow, ControlPause } from '../../../common/ipc/screen-control-api';
import { useIpcEvent } from '../../state/useIpcEvent';

const DOES: Readonly<Record<ControlAct, string>> = {
  click: 'Clicks', 'double-click': 'Double-clicks', 'right-click': 'Right-clicks', drag: 'Drags', scroll: 'Scrolls', type: 'Types in', keys: 'Presses keys in',
};

const WAITS: Readonly<Record<ControlPause, string>> = {
  asked: 'Paused.',
  sure: 'Paused.',
  user: 'Paused: the mouse or the keyboard was touched.',
  caps: 'Paused: Caps Lock is on. Turn it off, then resume.',
  unseen: 'Paused: this frame could not be seen.',
  screen: 'Paused: the screen was locked, or looking at it was stopped.',
};

const PRESSES: Readonly<Record<ControlAct, string>> = {
  click: 'click', 'double-click': 'double-click', 'right-click': 'right-click', drag: 'drag', scroll: 'scroll', type: 'type in', keys: 'press',
};

/** What it asks the user about, by the name the system gives it; where it gives none, by what the model reads, and it says so. */
export function questionOf({ name, target, isCalled, keys }: NonNullable<ControlNow['asks']>): string {
  const on = keys ? `${keys} in ` : '';
  if (!isCalled) return `About to ${PRESSES[name]} ${on}what it reads as “${target}”. Do it?`;
  const reads = isCalled === target ? '' : `, which it reads as “${target}”`;
  return `About to ${PRESSES[name]} ${on}“${isCalled}”${reads}. Do it?`;
}

/** The name of what it uses is what the model reads in the picture: nothing here says that it is so. */
export function saysOf({ doing, why, act }: ControlNow): string {
  switch (doing) {
    case 'paused': return WAITS[why ?? 'asked'];
    case 'asking': return 'Waits for your answer in Axiboard.';
    case 'looking': return 'Looks at the window.';
    case 'thinking': return 'Thinks about what comes next.';
    case 'waiting': return 'Waits for the mouse and the keyboard to be still.';
    case 'acting': return act ? `${DOES[act.name]} what it reads as “${act.target}”.` : '';
  }
}

export function timeOf(leftMs: number): string {
  const seconds = Math.ceil(leftMs / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

const ask = (what: ControlAsk) => (): void => { void window.api.askScreenControl(what); };

/** While it asks, to go on is a no to what it asks about: the button says so. */
export function ControlFrame(): React.ReactElement | null {
  const [now, setNow] = React.useState<ControlNow | null>(null);
  // What was said while the page was loading; anything told since is newer.
  React.useEffect(() => { void window.api.getScreenControl().then((first) => { setNow(told => told ?? first); }); }, []);
  useIpcEvent(window.api.onScreenControlChanged, setNow);
  if (!now) return null;
  const { app, place, text, doing, asks, leftMs, sent } = now;
  const isPaused = doing === 'paused';
  const does = doing === 'asking' ? 'asks to use' : 'is using';
  return (
    <section className="screen-control" data-doing={doing} aria-label="Axiboard is using the screen">
      <header>
        <span className="screen-control-app">Axiboard {isPaused ? 'has paused in' : does} {app}</span>
        {leftMs === null ? null : <span className="screen-control-time" title="Time left">{timeOf(leftMs)}</span>}
      </header>
      <p className="screen-control-step" title={text}>Step {place}: {text}</p>
      {asks
        ? <div className="screen-control-asks" role="alert"><p className="screen-control-doing" title={questionOf(asks)}>{questionOf(asks)}</p><button type="button" onClick={ask('do-it')}>Do it</button></div>
        : <p className="screen-control-doing" role="status">{saysOf(now)}</p>}
      {sent?.pictures ? <p className="screen-control-sent">{sent.pictures === 1 ? '1 picture of the window' : `${sent.pictures} pictures of the window`} went to {sent.to}.</p> : null}
      <footer>
        <button type="button" disabled={isPaused} onClick={ask('pause')}>Pause</button>
        <button type="button" disabled={!isPaused} onClick={ask('resume')}>{asks ? 'Skip it' : 'Resume'}</button>
        <button type="button" className="screen-control-stop" onClick={ask('stop')}>Stop</button>
      </footer>
    </section>
  );
}
