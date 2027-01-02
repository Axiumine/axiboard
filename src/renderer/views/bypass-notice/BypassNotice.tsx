// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The notice that Claude runs in Bypass mode, in the box at the foot of the projects list (views/star has its place the rest
// of the time). It stays until the user keeps the mode or changes it in the settings; src/main/bypass-notice.ts says who
// sees it. It changes no mode by itself.
import * as React from 'react';
import { projectWindow, sessionWindow } from '../../app/shell/state';
import { optionalApi } from '../../state/optional-api';
import { useIpcEvent } from '../../state/useIpcEvent';
import { openSettingsPage } from '../palette/settings-commands';

const TITLE = 'Claude runs in Bypass mode';

/** Whether it is to be shown in this window, and what puts it away. */
export function useBypassNotice(): { isDue: boolean; keep: () => void } {
  const [isDue, setDue] = React.useState(false);
  const look = React.useCallback(async () => {
    // Another window has no projects list to show it under.
    if (projectWindow() || sessionWindow()) return;
    setDue((await optionalApi()?.getBypassNotice?.()) === true);
  }, []);
  React.useEffect(() => {
    void look();
  }, [look]);
  useIpcEvent(optionalApi()?.onGlobalSettingsChanged, ({ changed }) => {
    if (changed?.includes('permissionMode')) void look();
  });
  return {
    isDue,
    keep: () => {
      setDue(false);
      void window.api.endBypassNotice();
    },
  };
}

/** `bar`: the element it is drawn in, which shows while it is `due`. */
export function BypassNotice({ bar, keep }: Readonly<{ bar: HTMLElement; keep: () => void }>): React.ReactElement {
  React.useLayoutEffect(() => {
    bar.classList.add('due');
    return () => {
      bar.classList.remove('due');
    };
  }, [bar]);
  return (
    <section className="donate-box" aria-label={TITLE}>
      <div className="donate-copy">
        <span className="donate-title">{TITLE}</span>
        <span className="donate-sub">It runs every command and changes every file without asking. New installs of Axiboard used to start this way, so you may not have chosen it. Nothing has changed.</span>
      </div>
      <div className="donate-row">
        <button type="button" className="settings-check-updates-btn" onClick={keep}>
          Keep Bypass
        </button>
        <button
          type="button"
          className="settings-check-updates-btn"
          onClick={() => {
            void openSettingsPage('agents');
          }}
        >
          Review…
        </button>
      </div>
    </section>
  );
}
