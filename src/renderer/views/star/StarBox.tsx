// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The box that asks for a star on GitHub, pinned at the foot of the Projects tab (#donate-bar, which app/shell/tabs.ts
// shows with that tab). When it shows: star-prompt.ts. It looks as the donation box does (views/donate).
import * as React from 'react';
import { projectWindow, sessionWindow } from '../../app/shell/state';
import { StarPrompt } from './star-prompt';

const STEP_MS = 60 * 1000;

const STAR = (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M12 2.5l2.9 6.2 6.8.8-5 4.6 1.3 6.7L12 17.5l-6 3.3 1.3-6.7-5-4.6 6.8-.8z" />
  </svg>
);
const CROSS = (
  <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true">
    <path d="M6 6l12 12M18 6L6 18" />
  </svg>
);

/** Tells the prompt of the time Axiboard is in use: in the main window, a minute at a time while it is in sight. */
function useTimeOfUse(prompt: StarPrompt): void {
  React.useEffect(() => {
    if (projectWindow() || sessionWindow()) return undefined;
    let last = Date.now();
    const id = setInterval(() => {
      const now = Date.now();
      const step = now - last;
      last = now;
      if (!document.hidden) void prompt.use(step);
    }, STEP_MS);
    return () => {
      clearInterval(id);
    };
  }, [prompt]);
}

/**
 * The box, drawn in `bar`: the bar is `due` when the box should show. The time of use is the main window's, while it is
 * not minimized: a project window or a session window has no projects list and does not count.
 */
export function StarBar({ bar }: { readonly bar: HTMLElement }): React.ReactElement {
  const [prompt] = React.useState(
    () =>
      new StarPrompt({
        ask: () => window.api.getGithubStar(),
        show: (due) => {
          bar.classList.toggle('due', due);
        },
        open: (url) => {
          void window.api.openExternal(url);
        },
      }),
  );
  useTimeOfUse(prompt);
  return (
    <div className="donate-box">
      <button
        type="button"
        className="donate-close"
        title="Close"
        aria-label="Close"
        onClick={() => {
          prompt.close();
        }}
      >
        {CROSS}
      </button>
      <div className="donate-copy">
        <span className="donate-title">Enjoying Axiboard?</span>
        <span className="donate-sub">A star on GitHub helps others find it.</span>
      </div>
      <div className="donate-row">
        <button
          type="button"
          className="donate-btn"
          onClick={() => {
            prompt.star();
          }}
        >
          {STAR}
          <span>Star on GitHub</span>
        </button>
      </div>
    </div>
  );
}
