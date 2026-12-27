// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the main window says by itself of an update of the app (src/main/app-updates.ts): a few words in the status bar,
// and the toast (#update-toast) with the two things the user decides, to download a new version and to restart into it.
// Later puts each off, for that version. Settings › Application has the same steps (views/settings/UpdateField.tsx).
import { createElement, useLayoutEffect } from 'react';
import type { UpdaterState } from '../../../common/ipc/updater-api';
import { releasePage } from '../../../common/repository';
import { ObservableValue } from '../../state/observable';
import { useValue } from '../../state/useStore';
import { mountIsland } from '../mount';
import { updateStatusBar } from './StatusBar';

const PUT_OFF_KEY = 'update-dismissed';

let statusTimer: ReturnType<typeof setTimeout> | null = null;

/** The status bar's words about the update, gone after `duration` ms when it is given. */
function say(text: string, duration?: number): void {
  if (statusTimer) clearTimeout(statusTimer);
  updateStatusBar({ updater: text });
  statusTimer = duration
    ? setTimeout(() => {
        updateStatusBar({ updater: '' });
      }, duration)
    : null;
}

function sayWhere({ phase, version, percent }: UpdaterState): void {
  switch (phase) {
    case 'idle':
      return;
    case 'checking':
      say('Checking for updates…');
      return;
    case 'current':
      say('Up to date', 3000);
      return;
    case 'available':
      say(`v${version} available`);
      return;
    case 'downloading':
      say(`Downloading v${version}… ${Math.round(percent ?? 0)}%`);
      return;
    case 'ready':
      say(`v${version} ready — restart to update`);
      return;
    case 'installing':
      say(`Installing v${version}…`);
      return;
    case 'failed':
      say('Update failed', 5000);
  }
}

/** What the toast asks: a step of a version, or nothing. */
export interface UpdateQuestion {
  version: string;
  step: 'available' | 'ready';
  /** This copy cannot install it: it opens its page. */
  manual: boolean;
}

export const updateQuestion = new ObservableValue<UpdateQuestion | null>(null);

const putOffAs = ({ step, version }: UpdateQuestion): string => `${step} ${version}`;

function questionOf({ mode, phase, version }: UpdaterState): UpdateQuestion | null {
  if (!version || (phase !== 'available' && phase !== 'ready')) return null;
  const question: UpdateQuestion = { version, step: phase, manual: mode === 'manual' };
  return localStorage.getItem(PUT_OFF_KEY) === putOffAs(question) ? null : question;
}

/** The updater's state, as the main process tells it. */
export function showUpdate(state: UpdaterState): void {
  sayWhere(state);
  updateQuestion.set(questionOf(state));
}

function accept({ step }: UpdateQuestion): void {
  updateQuestion.set(null);
  void (step === 'ready' ? window.api.updaterInstall() : window.api.updaterDownload());
}

function putOff(question: UpdateQuestion): void {
  updateQuestion.set(null);
  localStorage.setItem(PUT_OFF_KEY, putOffAs(question));
}

const acceptLabel = ({ step, manual }: UpdateQuestion): string => {
  if (step === 'ready') return 'Restart';
  return manual ? 'Open Download Page' : 'Download';
};

/** The toast's content; `host` is #update-toast itself, whose `hidden` class follows the question. */
export function UpdateToast({ host }: { readonly host: HTMLElement }): React.ReactElement | null {
  const question = useValue(updateQuestion);
  useLayoutEffect(() => {
    host.classList.toggle('hidden', !question);
  }, [host, question]);
  if (!question) return null;
  return (
    <>
      <span id="update-toast-msg">
        {question.step === 'ready' ? 'New Version Ready' : 'New Version Available'}
        <br />
        <span className="update-version">{`v${question.version}`}</span>
        {' ('}
        <a href={releasePage(question.version)} target="_blank" rel="noreferrer" className="update-notes-link">
          release notes
        </a>
        {')'}
      </span>
      <button
        type="button"
        id="update-restart-btn"
        onClick={() => {
          accept(question);
        }}
      >
        {acceptLabel(question)}
      </button>
      <button
        type="button"
        id="update-dismiss-btn"
        onClick={() => {
          putOff(question);
        }}
      >
        Later
      </button>
    </>
  );
}

/** At the start of the shell: the toast in its place, and the updater listened to. */
export function followUpdates(): void {
  const host = document.getElementById('update-toast');
  if (host) mountIsland(host, createElement(UpdateToast, { host }), { sync: true });
  window.api.onUpdaterEvent(showUpdate);
}
