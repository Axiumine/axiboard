// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Updating Axiboard on the computer, as the phone and the terminal (Axiboard Server) show it: the version there,
// where an update is (the desktop's words, Settings › Application), what can be pressed and which page is worth a
// look. No DOM, no Node.
import type { Result } from './remote/contract';

type UpdateState = Result<'updater-state'>;
type UpdateAction = 'check' | 'download' | 'install';

const SOURCE_ADDRESS = 'github.com/Axiumine/axiboard';

const WORDS: Record<UpdateState['phase'], (state: UpdateState) => string> = {
  idle: () => '',
  checking: () => 'checking…',
  current: () => 'up to date',
  available: ({ version }) => `v${version} available`,
  downloading: ({ version, percent }) => `downloading v${version}, ${Math.round(percent ?? 0)}%`,
  ready: ({ version }) => `v${version} ready, restart to update`,
  installing: ({ version }) => `installing v${version}…`,
  failed: ({ problem }) => `update failed. ${problem}`,
};

const UPDATE_LABELS: Readonly<Record<UpdateAction, string>> = { check: 'Check for Updates', download: 'Download', install: 'Restart to Update' };

const MANUAL_HINT = 'This copy cannot install it: get it from the download page on the computer.';

/** What is asked before the computer restarts into the new version. */
const RESTART = {
  title: 'Restart to update?',
  text: 'Axiboard on the computer closes and opens again: the connection drops and comes back. Sessions that run inside Axiboard stop with it; those herdr-core keeps go on. With unsaved text there, the computer asks first.',
  yes: 'Restart',
} as const;

function releasePage(version?: string): string {
  const page = version ? `tag/v${version}` : 'latest';
  return `https://${SOURCE_ADDRESS}/releases/${page}`;
}

/** The version in use and where an update is, on one line. */
function updateLine(current: string | null, state: UpdateState): string {
  const words = state.mode === 'off' ? 'this copy does not update itself' : WORDS[state.phase](state);
  const after = words ? ` — ${words}` : '';
  return `v${current ?? '?'}${after}`;
}

/** What can be pressed now. */
function updateActions({ mode, phase }: UpdateState): UpdateAction[] {
  if (phase === 'ready') return ['install'];
  if (mode !== 'auto') return [];
  if (phase === 'available') return ['download'];
  return phase === 'idle' || phase === 'current' || phase === 'failed' ? ['check'] : [];
}

/** The pages worth a look: the notes of the new version, and the files to install by hand after a failure or in a copy that cannot. */
function updatePages({ mode, phase, version }: UpdateState): { label: string; url: string }[] {
  const notes = phase === 'available' || phase === 'ready' ? [{ label: 'Release notes', url: releasePage(version) }] : [];
  const download = phase === 'failed' || mode !== 'auto' ? [{ label: 'Download page', url: releasePage() }] : [];
  return [...notes, ...download];
}

export type { UpdateState, UpdateAction };
export { SOURCE_ADDRESS, UPDATE_LABELS, MANUAL_HINT, RESTART, releasePage, updateLine, updateActions, updatePages };
