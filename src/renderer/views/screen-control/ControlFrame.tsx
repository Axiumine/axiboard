// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What Axiboard does with the mouse and the keyboard, while it has them. Its
// three buttons are always there, each in its place: reaching for Pause already
// pauses it, and what is then under the pointer must not be Resume. The yes to
// something it asks about is away from them, beside its question.
import * as React from 'react';
import type { ControlAct, ControlAsk, ControlNow, ControlPause, ControlQuestion } from '../../../common/ipc/screen-control-api';
import { useIpcEvent } from '../../state/useIpcEvent';

const DOES: Readonly<Record<ControlAct, string>> = {
  click: 'Clicks', 'double-click': 'Double-clicks', 'right-click': 'Right-clicks', drag: 'Drags', scroll: 'Scrolls', type: 'Types in', keys: 'Presses keys in',
};

const WAITS: Readonly<Record<ControlPause, string>> = {
  asked: 'Paused.',
  sure: 'Paused.',
  user: 'Paused: the mouse or the keyboard was touched.',
  caps: 'Paused: Caps Lock is on. Turn it off, then resume.',
  composing: 'Paused: an input method is on. Switch to a plain keyboard, then resume.',
  unseen: 'Paused: this frame could not be seen.',
  screen: 'Paused: the screen was locked, or looking at it was stopped.',
};

const PRESSES: Readonly<Record<ControlAct, string>> = {
  click: 'click', 'double-click': 'double-click', 'right-click': 'right-click', drag: 'drag', scroll: 'scroll', type: 'type in', keys: 'press',
};

const ask = (what: ControlAsk) => (): void => { void window.api.askScreenControl(what); };

const MAY: Readonly<Record<ControlQuestion['may'][number], string>> = { deletes: 'delete', moves: 'move', overwrites: 'overwrite', publishes: 'send' };
const anyOf = new Intl.ListFormat('en', { type: 'disjunction' });

/** A name that somebody else wrote. In whatever direction it is written, the words around it stay where they are. */
const Name = ({ children }: { readonly children: string }): React.ReactElement => <>“<bdi>{children}</bdi>”</>;

/** What it asks the user about, by the name the system gives it; where it gives none, by what the model reads, and it says so. */
function Question({ asks: { name, target, isCalled, keys } }: { readonly asks: ControlQuestion }): React.ReactElement {
  const does = keys ? `${PRESSES[name]} ${keys} in` : PRESSES[name];
  const about = `About to ${does} `;
  if (!isCalled) return <>{about}what it reads as <Name>{target}</Name>. This system does not say what it is: look at the picture.</>;
  return <>{about}<Name>{isCalled}</Name>{isCalled === target ? null : <>, which it reads as <Name>{target}</Name></>}.</>;
}

/** What the model may not have seen that it did already. */
const Again = ({ asks: { target, isCalled, keys } }: { readonly asks: ControlQuestion }): React.ReactElement => (
  <p className="screen-control-may">Axiboard already pressed {keys ? `${keys} in ` : ''}<Name>{isCalled || target}</Name> in this step. Press it again?</p>
);

interface PictureProps { readonly image: string; readonly width: number; readonly alt: string; readonly places: readonly Readonly<{ x: number; y: number }>[] }

/** The picture itself, with a ring around each place: what the user says yes to is there, whatever the words above say. */
const Picture = ({ image, width, alt, places }: PictureProps): React.ReactElement => (
  <span className="screen-control-picture" style={{ width }}>
    <img src={image} alt={alt} />
    {places.map(({ x, y }, index) => <span key={index} className="screen-control-place" style={{ left: `${x * 100}%`, top: `${y * 100}%` }} />)}
  </span>
);

/** Which window it is, and where in it: a part of an empty field looks like any other. */
const Where = ({ where: { app, title, whole } }: { readonly where: ControlQuestion['where'] }): React.ReactElement => (
  <div className="screen-control-where">
    {whole ? <Picture {...whole} alt="All of the window" /> : null}
    <p>In <Name>{app}</Name>{title ? <>, the window <Name>{title}</Name></> : null}.</p>
  </div>
);

function Asks({ asks }: { readonly asks: ControlQuestion }): React.ReactElement {
  const { text, may, opens, again, seen, where } = asks;
  return (
    <div className="screen-control-asks" role="alert">
      <div className="screen-control-question">
        <p><Question asks={asks} /></p>
        {again ? <Again asks={asks} /> : null}
        {may.length ? <p className="screen-control-may">It may {anyOf.format(may.map(kind => MAY[kind]))} something.</p> : null}
        {opens ? <p className="screen-control-may">It may open a file, and that can start a program.</p> : null}
        <div className="screen-control-seen">{seen.map(({ image, width, at }, index) => <Picture key={index} image={image} width={width} alt={at ? 'The window, where it goes' : 'The window it goes to'} places={at ? [at] : []} />)}</div>
        <Where where={where} />
        {text ? <p className="screen-control-text" aria-label="The text">{text}</p> : null}
      </div>
      <button type="button" onClick={ask('do-it')}>Do it</button>
    </div>
  );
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
        ? <Asks asks={asks} />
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
