// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What Axiboard does with the mouse and the keyboard, while it has them. Its
// three buttons are always there, each in its place: reaching for Pause already
// pauses it, and what is then under the pointer must not be Resume. The yes to
// something it asks about is away from them, beside its question.
import * as React from 'react';
import type { ControlAct, ControlAsk, ControlNow, ControlPause, ControlQuestion, ControlWarning } from '../../../common/ipc/screen-control-api';
import { useIpcEvent } from '../../state/useIpcEvent';

const DOES: Readonly<Record<ControlAct, string>> = {
  click: 'Clicking',
  'double-click': 'Double-clicking',
  'right-click': 'Right-clicking',
  drag: 'Dragging',
  scroll: 'Scrolling',
  type: 'Typing in',
  keys: 'Pressing keys in',
};

const WAITS: Readonly<Record<ControlPause, string>> = {
  asked: 'Paused. Click Resume to go on.',
  sure: 'Paused.',
  user: 'Paused: the mouse or the keyboard was touched. Click Resume to go on.',
  caps: 'Paused: Caps Lock is on. Turn it off, then click Resume.',
  composing: 'Paused: the keyboard is set to write a language such as Chinese or Japanese. Switch to a plain keyboard, then click Resume.',
  unseen: 'Paused: this window was hidden. Click Resume to go on.',
  screen: 'Paused: the screen was locked, or you pressed the keys that pause everything. Click Resume to go on.',
  still: 'Paused: Axiboard waited three times and nothing changed in the window. Click Resume to wait longer.',
};

const PRESSES: Readonly<Record<ControlAct, string>> = {
  click: 'click',
  'double-click': 'double-click',
  'right-click': 'right-click',
  drag: 'drag',
  scroll: 'scroll',
  type: 'type in',
  keys: 'press',
};

const ask = (what: ControlAsk) => (): void => {
  void window.api.askScreenControl(what);
};

const MAY: Readonly<Record<ControlQuestion['may'][number], string>> = { deletes: 'delete', moves: 'move', overwrites: 'overwrite', publishes: 'send' };
const anyOf = new Intl.ListFormat('en', { type: 'disjunction' });

/** A name that somebody else wrote. In whatever direction it is written, the words around it stay where they are. */
const Name = ({ children }: { readonly children: string }): React.ReactElement => (
  <>
    “<bdi>{children}</bdi>”
  </>
);

/** What it asks the user about, by the name the system gives it; where it gives none, by what it looks like to the model, and the picture is what tells. */
function Question({ asks: { name, target, isCalled, keys } }: { readonly asks: ControlQuestion }): React.ReactElement {
  const does = keys ? `${PRESSES[name]} ${keys} in` : PRESSES[name];
  const about = `Axiboard wants to ${does} `;
  if (!isCalled)
    return (
      <>
        {about}what looks like <Name>{target}</Name>. Check the picture: is it the right place?
      </>
    );
  return (
    <>
      {about}
      <Name>{isCalled}</Name>
      {isCalled === target ? (
        '.'
      ) : (
        <>
          , which it took for <Name>{target}</Name>. Check the picture.
        </>
      )}
    </>
  );
}

/** What the user is to know before they say yes. Nothing is said to have changed nothing unless it was looked at. */
const WARNS: Readonly<Record<Exclude<ControlWarning, 'again'>, string>> = {
  opens: 'This may open a file, and a file can start a program.',
  twice: 'One click is enough here: a double-click may do it twice.',
  'no-field': 'This does not look like a place to write in. Typing here may do something else, such as press a button.',
  unnamed: '“Do it” lets Axiboard type in the fields without a name of this window, until this step ends or you pause it.',
  still: 'Axiboard scrolled three times and nothing moved. Scroll again?',
  same: 'Axiboard did this three times in a row and nothing else in the window changed. Do it again?',
};

function Warning({ warning, asks: { target, isCalled, keys, text } }: { readonly warning: ControlWarning; readonly asks: ControlQuestion }): React.ReactElement {
  if (warning !== 'again') return <>{WARNS[warning]}</>;
  if (text) return <>Axiboard already typed this text there in this step. Type it again?</>;
  return (
    <>
      Axiboard already pressed {keys ? `${keys} in ` : ''}
      <Name>{isCalled || target}</Name> in this step. Press it again?
    </>
  );
}

interface PictureProps {
  readonly image: string;
  readonly width: number;
  readonly alt: string;
  readonly places: readonly Readonly<{ x: number; y: number }>[];
}

/** The picture itself, with a ring around each place: what the user says yes to is there, whatever the words above say. */
const Picture = ({ image, width, alt, places }: PictureProps): React.ReactElement => (
  <span className="screen-control-picture" style={{ width }}>
    <img src={image} alt={alt} />
    {places.map(({ x, y }, index) => (
      <span key={index} className="screen-control-place" style={{ left: `${x * 100}%`, top: `${y * 100}%` }} />
    ))}
  </span>
);

/** Which window it is, and where in it: a part of an empty field looks like any other. */
const Where = ({ where: { app, title, whole } }: { readonly where: ControlQuestion['where'] }): React.ReactElement => (
  <div className="screen-control-where">
    {whole ? <Picture {...whole} alt="All of the window" /> : null}
    <p>
      App: <Name>{app}</Name>.
      {title ? (
        <>
          {' '}
          Window: <Name>{title}</Name>.
        </>
      ) : null}
    </p>
  </div>
);

function Asks({ asks }: { readonly asks: ControlQuestion }): React.ReactElement {
  const { text, may, warns, seen, where } = asks;
  return (
    <div className="screen-control-asks" role="alert">
      <div className="screen-control-question">
        <p>
          <Question asks={asks} />
        </p>
        {warns.map((warning) => (
          <p key={warning} className="screen-control-may">
            <Warning warning={warning} asks={asks} />
          </p>
        ))}
        {may.length ? <p className="screen-control-may">This may {anyOf.format(may.map((kind) => MAY[kind]))} something.</p> : null}
        <div className="screen-control-seen">
          {seen.map(({ image, width, at }, index) => (
            <Picture key={index} image={image} width={width} alt={at ? 'The window, where it goes' : 'The window it goes to'} places={at ? [at] : []} />
          ))}
        </div>
        <Where where={where} />
        {text ? (
          <div>
            <p>Axiboard will type:</p>
            <p className="screen-control-text" aria-label="The text">
              {text}
            </p>
          </div>
        ) : null}
      </div>
      <button type="button" onClick={ask('do-it')}>
        Do it
      </button>
    </div>
  );
}

/** The name of what it uses is what the model reads in the picture: nothing here says that it is so. */
export function saysOf({ doing, why, act }: ControlNow): string {
  switch (doing) {
    case 'paused':
      return WAITS[why ?? 'asked'];
    case 'asking':
      return 'Answer the question in Axiboard.';
    case 'looking':
      return 'Looking at the window…';
    case 'thinking':
      return 'Deciding what to do next…';
    case 'waiting':
      return 'Waiting for you to let go of the mouse and the keyboard…';
    case 'acting':
      return act ? `${DOES[act.name]} what looks like “${act.target}”…` : '';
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
  React.useEffect(() => {
    void window.api.getScreenControl().then((first) => {
      setNow((told) => told ?? first);
    });
  }, []);
  useIpcEvent(window.api.onScreenControlChanged, setNow);
  if (!now) return null;
  const { app, place, text, doing, asks, leftMs, sent } = now;
  const isPaused = doing === 'paused';
  const does = doing === 'asking' ? 'asks to use' : 'is using';
  return (
    <section className="screen-control" data-doing={doing} aria-label="Axiboard is using the screen">
      <header>
        <span className="screen-control-app">
          Axiboard {isPaused ? 'has paused in' : does} {app}
        </span>
        {leftMs === null ? null : <span className="screen-control-time">{timeOf(leftMs)} left</span>}
      </header>
      <p className="screen-control-step" title={text}>
        Step {place}: {text}
      </p>
      {asks ? (
        <Asks asks={asks} />
      ) : (
        <p className="screen-control-doing" role="status">
          {saysOf(now)}
        </p>
      )}
      {sent?.pictures ? (
        <p className="screen-control-sent">
          {sent.pictures === 1 ? '1 picture of the window' : `${sent.pictures} pictures of the window`} went to {sent.to}.
        </p>
      ) : null}
      <footer>
        <button type="button" disabled={isPaused} onClick={ask('pause')}>
          Pause
        </button>
        <button type="button" disabled={!isPaused} onClick={ask('resume')}>
          {asks ? 'Skip it' : 'Resume'}
        </button>
        <button type="button" className="screen-control-stop" onClick={ask('stop')}>
          Stop
        </button>
      </footer>
    </section>
  );
}
