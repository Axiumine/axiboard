// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Version row of Settings › Application: the version in use, where an update is, and one button for what comes next:
// look for a new version, download it, restart into it (src/main/app-updates.ts does each).
import * as React from 'react';
import type { UpdatePhase, UpdaterState } from '../../../common/ipc/updater-api';
import { releasePage } from '../../../common/repository';
import { useIpcEvent } from '../../state/useIpcEvent';

interface Step {
  label: string;
  /** Nothing to press while the updater works. */
  run?: () => Promise<void>;
}

/** What the button does now. */
function nextStep({ mode, phase }: UpdaterState): Step {
  const openPage = { label: 'Open Download Page', run: () => window.api.updaterDownload() };
  if (mode === 'off') return openPage;
  switch (phase) {
    case 'checking':
      return { label: 'Check for Updates' };
    case 'available':
      return mode === 'manual' ? openPage : { label: 'Download', run: () => window.api.updaterDownload() };
    case 'downloading':
      return { label: 'Downloading…' };
    case 'ready':
      return { label: 'Restart to Update', run: () => window.api.updaterInstall() };
    case 'installing':
      return { label: 'Restarting…' };
    default:
      return { label: 'Check for Updates', run: () => window.api.updaterCheck() };
  }
}

/** Where the update is, in words; nothing before the first check. */
const WORDS: Record<UpdatePhase, (state: UpdaterState) => string> = {
  idle: () => '',
  checking: () => 'checking…',
  current: () => 'up to date',
  available: ({ version }) => `v${version} available`,
  downloading: ({ version, percent }) => `downloading v${version}, ${Math.round(percent ?? 0)}%`,
  ready: ({ version }) => `v${version} ready, restart to update`,
  installing: ({ version }) => `installing v${version}…`,
  failed: ({ problem }) => `update failed. ${problem}`,
};
const progress = (state: UpdaterState): string => (state.mode === 'off' ? 'this copy does not update itself' : WORDS[state.phase](state));

/** The page worth a look now: the notes of the new version, or, after a failure, the files to install by hand. */
function pageOf({ phase, version }: UpdaterState): { text: string; url: string } | null {
  if (phase === 'available' || phase === 'ready') return { text: 'Release notes', url: releasePage(version) };
  return phase === 'failed' ? { text: 'Download page', url: releasePage() } : null;
}

const follow = (listener: (state: UpdaterState) => void): (() => void) => window.api.onUpdaterEvent(listener);

export function UpdateField(): React.ReactElement {
  const [current, setCurrent] = React.useState('');
  const [state, setState] = React.useState<UpdaterState | null>(null);
  useIpcEvent(follow, setState);
  React.useEffect(() => {
    void window.api.getAppVersion().then((version) => {
      setCurrent(`v${version}`);
    });
    // What the updater says meanwhile is newer than this answer.
    void window.api.getUpdaterState().then((now) => {
      setState((told) => told ?? now);
    });
  }, []);
  const at = state ?? { mode: 'auto', phase: 'idle' };
  const words = progress(at);
  const page = pageOf(at);
  const { label, run } = nextStep(at);
  return (
    <div className="settings-field">
      <div className="settings-field-info">
        <span className="settings-label">Version</span>
        <div className="settings-description">
          <span id="sv-current-version">{current}</span>{' '}
          <span id="sv-update-status" role="status">
            {words ? `— ${words}` : ''}
          </span>{' '}
          {page ? (
            <a href={page.url} target="_blank" rel="noreferrer" className="update-notes-link">
              {page.text}
            </a>
          ) : null}
        </div>
      </div>
      <div className="settings-field-control">
        <button
          type="button"
          className="settings-check-updates-btn"
          id="sv-check-updates-btn"
          disabled={!run}
          onClick={() => {
            void run?.();
          }}
        >
          {label}
        </button>
      </div>
    </div>
  );
}
