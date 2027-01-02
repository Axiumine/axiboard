// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a session whose turn is over waits for, and for how long: a grey
// hourglass that does not move, as nothing is asked of the user. Without one,
// what its CLI still runs in the background: the session itself has finished.
import { useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { awaitingShort, awaitingText, backgroundShort, backgroundText } from '../../../shared/src/session-awaiting-text';
import { useAwaitingNow } from '../app/shell/awaiting-now';
import type { Awaited } from '../state/session-awaiting';
import { Icon } from './Icon';
import { PICONS } from './icons';

const MINUTE = 60_000;

interface MarkProps {
  sessionId: string | (() => string);
  className?: string;
  /** The whole sentence in place of the short one, where there is room for it. */
  sentence?: boolean;
}

/** The short words and the whole sentence, as of the last minute: what they say can be newer, as a mark stays while it changes. */
function wordsOf({ awaiting, background }: Awaited, minute: number): [short: string, text: string] {
  const now = Math.max(minute, awaiting ? awaiting.since : background.since);
  return awaiting ? [awaitingShort(awaiting, now), awaitingText(awaiting, now)] : [backgroundShort(background, now), backgroundText(background, now)];
}

/** The short words: where there is no room, what it waits for is cut and for how long stays. */
function Short({ text }: Readonly<{ text: string }>): ReactElement {
  const cut = text.lastIndexOf(' · ');
  const end = cut < 0 ? text.length : cut;
  return (
    <>
      <span className="awaiting-mark-what">{text.slice(0, end)}</span>
      {text.slice(end)}
    </>
  );
}

function Mark({ awaited, className, sentence }: Readonly<{ awaited: Awaited; className: string | undefined; sentence: boolean }>): ReactElement {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(Date.now());
    }, MINUTE);
    return () => {
      window.clearInterval(timer);
    };
  }, []);
  const [short, text] = wordsOf(awaited, now);
  return (
    <span className={className ? `awaiting-mark ${className}` : 'awaiting-mark'} title={text}>
      {awaited.awaiting ? <Icon svg={PICONS.hourglass(10)} /> : null}
      {sentence ? text : <Short text={short} />}
    </span>
  );
}

export function AwaitingMark({ sessionId, className, sentence = false }: Readonly<MarkProps>): ReactElement | null {
  const awaited = useAwaitingNow(sessionId);
  return awaited ? <Mark awaited={awaited} className={className} sentence={sentence} /> : null;
}
