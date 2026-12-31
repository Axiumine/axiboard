// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The words of a dictation that could not go where they were meant to, for the
// user to copy, and why; or why there was no dictation.
import type * as React from 'react';
import { useValue } from '../../state/useStore';
import { dictationNews } from './dictation-news';

const close = (): void => {
  dictationNews.set(null);
};

export function DictationNotice(): React.ReactElement | null {
  const news = useValue(dictationNews);
  if (!news) return null;
  const { why, words } = news;
  const copy = (): void => {
    void navigator.clipboard.writeText(words).then(close);
  };
  return (
    <div className="dictation-notice" role="status">
      <div>{why}</div>
      {words ? <div className="dictation-words">{words}</div> : null}
      <div className="dictation-actions">
        {words ? (
          <button type="button" className="settings-check-updates-btn" onClick={copy}>
            Copy
          </button>
        ) : null}
        <button type="button" className="settings-check-updates-btn" onClick={close}>
          Close
        </button>
      </div>
    </div>
  );
}
