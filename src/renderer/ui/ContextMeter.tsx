// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How much of its context a session has used: the number of tokens, and, only
// when the size of the window is known, a thin bar that warns near the end.
// Nothing at all while the value is not known (or the switch is off).
import type { ReactElement } from 'react';
import { contextLevel, contextShare, contextShort, contextText } from '../../../shared/src/context-usage-text';
import { useSessionContext } from '../state/session-context';

interface MeterProps {
  sessionId: string | (() => string);
  className?: string;
  /** The whole sentence in place of the short count, where there is room for it. */
  sentence?: boolean;
}

export function ContextMeter({ sessionId, className, sentence = false }: Readonly<MeterProps>): ReactElement | null {
  const usage = useSessionContext(sessionId);
  if (!usage) return null;
  const share = contextShare(usage);
  const text = contextText(usage);
  const classes = ['context-meter', share === null ? '' : `is-${contextLevel(share)}`, className ?? ''].filter(Boolean).join(' ');
  return (
    <span className={classes} role="img" aria-label={text} title={text}>
      {share === null ? null : (
        <span className="context-meter-track">
          <span className="context-meter-fill" style={{ width: `${share}%` }} />
        </span>
      )}
      <span>{sentence ? text : contextShort(usage)}</span>
    </span>
  );
}
