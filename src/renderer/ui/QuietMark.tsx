// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// For how long a session at work has written nothing, or one of its commands
// has run. Nothing at all while it moves, waits for the user or is idle.
import { useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import type { SessionQuiet } from '../../../shared/src/remote/dto';
import { quietShort, quietText } from '../../../shared/src/session-quiet-text';
import { useSessionQuiet } from '../state/session-quiet';

const MINUTE = 60_000;

interface MarkProps {
  sessionId: string | (() => string);
  className?: string;
  /** The whole sentence in place of the short one, where there is room for it. */
  sentence?: boolean;
}

function Mark({ quiet, className, sentence }: Readonly<{ quiet: SessionQuiet; className: string | undefined; sentence: boolean }>): ReactElement {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(Date.now());
    }, MINUTE);
    return () => {
      window.clearInterval(timer);
    };
  }, []);
  // A mark that stays while what it says changes: never a time before that.
  const at = Math.max(now, quiet.since);
  const text = quietText(quiet, at);
  return (
    <span className={className ? `quiet-mark ${className}` : 'quiet-mark'} title={text}>
      {sentence ? text : quietShort(quiet, at)}
    </span>
  );
}

export function QuietMark({ sessionId, className, sentence = false }: Readonly<MarkProps>): ReactElement | null {
  const quiet = useSessionQuiet(sessionId);
  return quiet ? <Mark quiet={quiet} className={className} sentence={sentence} /> : null;
}
