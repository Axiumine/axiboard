// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The bar of a dictation that a button opened: what was said so far, how it is
// written, and its end. It stays where it opened until the user stops it, also
// when they leave the field or go to another page.
import * as React from 'react';
import { createPortal } from 'react-dom';
import type { ListeningNow } from '../../../common/ipc/listening-api';
import { sizeText } from '../../../common/size-text';
import { REACT_OWNED } from '../../ui/overlay-target';
import { useDrag } from './bar-drag';
import { BAR } from './focused-field';
import { wordsOf } from './Indicator';
import { cancelDictation, closeBar, stopDictation } from './until-stop';
import type { ShownDictation } from './until-stop';

const BUTTON = 'settings-check-updates-btn';

/** The words so far, the last ones in sight; before there are any, what the microphone does. */
function Words({ words, state }: Readonly<{ words: string; state: string }>): React.ReactElement {
  const box = React.useRef<HTMLDivElement>(null);
  React.useLayoutEffect(() => {
    /* v8 ignore else -- the box is attached before its layout effects run */ if (box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [words]);
  return (
    <div className="dictation-bar-words" data-empty={words === ''} ref={box}>
      {words || state}
    </div>
  );
}

function Coming({ coming }: Readonly<{ coming: ShownDictation['coming'] }>): React.ReactElement {
  if (!coming) return <div className="dictation-bar-words">Getting ready…</div>;
  const { name, bytes, totalBytes } = coming;
  return (
    <div className="dictation-bar-words">
      <div>{`Downloading ${name}, which writes what you say: ${sizeText(bytes)} of ${sizeText(totalBytes)}`}</div>
      <progress max={totalBytes} value={bytes} aria-label={`Download of ${name}`} />
    </div>
  );
}

/** Whether each sentence is written as it is said: the same as in Settings › Voice. A button, as the label of a checkbox would take the focus from the field. */
function LiveSwitch({ isLive }: Readonly<{ isLive: boolean }>): React.ReactElement {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={isLive}
      className="dictation-bar-live"
      onClick={() => {
        void window.api.patchSetting('global', { voiceWriteWhileSpeaking: !isLive });
      }}
    >
      <span className="dictation-bar-slider" />
      Write while I speak
    </button>
  );
}

function Actions({ phase, isLive }: Readonly<{ phase: ShownDictation['phase']; isLive: boolean }>): React.ReactElement {
  if (phase === 'over')
    return (
      <button type="button" className={BUTTON} onClick={closeBar}>
        Close
      </button>
    );
  return (
    <>
      {phase === 'open' ? <LiveSwitch isLive={isLive} /> : null}
      <button type="button" className={BUTTON} title={phase === 'coming' ? 'Cancel the download' : 'Throw away what is not written yet'} onClick={cancelDictation}>
        Cancel
      </button>
      {phase === 'open' ? (
        <button type="button" className={`${BUTTON} dictation-bar-stop`} onClick={stopDictation}>
          Stop
        </button>
      ) : null}
    </>
  );
}

/** The sidebar's window may close while its bar is open: the microphone is never without one. */
const bodyOf = (view: Window): HTMLElement => (view.closed ? window : view).document.body;

export function DictationBar({ now, listening }: Readonly<{ now: ShownDictation; listening: ListeningNow | null }>): React.ReactPortal {
  const { at, phase, words, coming, told } = now;
  const { left, top } = useDrag(at.view) ?? at;
  // Not told of the microphone yet, it still has its Stop.
  const state = listening ? wordsOf(listening.state) : '';
  return createPortal(
    <div className={BAR} role="group" aria-label="Dictation" data-phase={phase} {...{ [REACT_OWNED]: '' }} style={{ '--bar-left': `${left}px`, '--bar-top': `${top}px` }}>
      {phase === 'coming' ? <Coming coming={coming} /> : null}
      {phase === 'over' ? (
        <div className="dictation-bar-words" role="status">
          {told}
        </div>
      ) : null}
      {phase === 'open' || phase === 'writing' ? <Words words={words} state={phase === 'writing' ? 'Writing…' : state} /> : null}
      <div className="dictation-bar-actions">
        <Actions phase={phase} isLive={listening?.dictation.isLive ?? false} />
      </div>
    </div>,
    bodyOf(at.view),
  );
}
