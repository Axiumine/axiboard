// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Above the oldest message shown: how many come before it, and buttons that
// load some of them (the first choice, 10, and the most one call may ask for).
import { useMemo } from 'react';
import { earlierChoices, earlierLabel } from '../../../../shared/src/earlier-messages';

export function LoadEarlier({ earlier, loading, onLoad }: Readonly<{ earlier: number; loading: boolean; onLoad: (count: number) => void }>) {
  const choices = useMemo(() => earlierChoices(earlier), [earlier]);
  if (loading) {
    return (
      <div className="chat-earlier" aria-live="polite">
        <span className="chat-spinner" aria-hidden />
        <span>Loading earlier messages…</span>
      </div>
    );
  }
  if (!choices.length) return null;
  const options = choices.length > 1 ? [...choices.slice(0, 1), ...choices.slice(-1)] : choices;
  return (
    <div className="chat-earlier">
      <span className="chat-faint">
        {earlier} earlier {earlier === 1 ? 'message is' : 'messages are'} not shown here.
      </span>
      <span className="chat-earlier-buttons">
        {options.map((count) => (
          <button key={count} type="button" className="chat-btn" onClick={() => onLoad(count)}>
            {earlierLabel(count)}
          </button>
        ))}
      </span>
    </div>
  );
}
