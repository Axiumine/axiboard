// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The last things the voice did in Axiboard, with Undo where there is a way
// back: what its own "undo the last thing" goes through.
import type { ReactElement } from 'react';
import { originId } from '../../../../shared/src/session-origin';
import { useSessionChanges } from '../session-changes/useSessionChanges';

const VOICE = originId('voice');
const SHOWN = 5;

export function ChangesByVoice(): ReactElement | null {
  const { rows, busy, refusal, undo } = useSessionChanges(VOICE);
  if (!rows?.length) return null;
  return (
    <section className="voice-changes" aria-label="Done by voice">
      <h3 className="voice-heading">Done by voice</h3>
      <ul className="voice-lines">
        {rows.slice(0, SHOWN).map((row) => (
          <li key={row.id} className="voice-change">
            <span className="voice-line-text" title={row.what}>
              {row.what}
            </span>
            <span className="voice-line-detail">{row.undoneAt === null ? new Date(row.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Undone'}</span>
            {row.canUndo ? (
              <button
                type="button"
                className="ws-btn ws-btn--sm"
                disabled={busy}
                onClick={() => {
                  void undo(row.id);
                }}
              >
                Undo
              </button>
            ) : null}
            {refusal?.id === row.id ? (
              <p className="voice-refusal" role="alert">
                {refusal.why}
              </p>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
