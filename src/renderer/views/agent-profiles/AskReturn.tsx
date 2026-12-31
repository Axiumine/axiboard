// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a session born from Ask offers: Insert in “<the session it was asked from>”, or Copy where the answer can only
// be copied. In the header of the session and of its pane, and under its last answer in the Chat.
import { useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { Icon } from '../../ui/Icon';
import { PICONS } from '../../ui/icons';
import { canAsk } from './ask-dialog';
import { copyAnswer, insertAnswer, useAskOrigin } from './ask-insert';

const SHORT = 28;
const shortTitle = (title: string): string => (title.length > SHORT ? `${title.slice(0, SHORT - 1).trimEnd()}…` : title);

/** How long the button says that it did what it does. */
const SAID_MS = 2500;

function useSaid(): [string, (said: string) => void] {
  const [said, setSaid] = useState('');
  useEffect(() => {
    if (!said) return undefined;
    const timer = window.setTimeout(() => setSaid(''), SAID_MS);
    return () => window.clearTimeout(timer);
  }, [said]);
  return [said, setSaid];
}

function Button({ sessionId, className, copies }: Readonly<{ sessionId: string; className: string; copies: boolean }>): ReactElement | null {
  const origin = useAskOrigin(sessionId);
  const [said, setSaid] = useSaid();
  if (!origin || (!origin.canInsert && !copies)) return null;
  const run = async (): Promise<void> => {
    if (!origin.canInsert) {
      if (await copyAnswer(sessionId)) setSaid('Copied');
    } else if (await insertAnswer(sessionId, origin)) setSaid('Put in the other session, not sent');
  };
  if (said) {
    return (
      <span className="agp-ask-done" role="status">
        <Icon svg={PICONS.check(13)} /> {said}
      </span>
    );
  }
  const label = origin.canInsert ? `Insert in “${shortTitle(origin.title)}”` : 'Copy answer';
  return (
    <button
      type="button"
      className={className}
      title={origin.canInsert ? `Put the last answer in the prompt of “${origin.title}”, without sending it` : `Copy the last answer, asked from “${origin.title}”`}
      onClick={(event) => {
        event.stopPropagation();
        void run();
      }}
    >
      <span className="agp-ask-return-label">{label}</span>
    </button>
  );
}

/** Nothing for a session that was not born from Ask. `copies` adds Copy where it cannot insert. */
export function AskReturn({ sessionId, className = 'ws-btn ws-btn--sm agp-ask-return', copies = true }: Readonly<{ sessionId: string; className?: string; copies?: boolean }>): ReactElement | null {
  return canAsk() ? <Button sessionId={sessionId} className={className} copies={copies} /> : null;
}
