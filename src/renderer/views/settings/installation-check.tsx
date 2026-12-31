// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The check of the installation (src/main/installation) for the pages that show it: Settings › Application, and the first
// steps in the app. Each part answers on its own, with the command to copy when something is missing.
import * as React from 'react';
import type { InstallationPart, InstallationRow } from '../../../../shared/src/installation';
import type { InstallationApi } from '../../../common/ipc/installation-api';

/** The part of window.api that is there: the page of an old test has none of it. */
const installationApi = (): Partial<InstallationApi> | undefined => window.api;

export interface Checked {
  /** Null until the first check. */
  parts: InstallationPart[] | null;
  /** The last answer of each part. */
  rows: ReadonlyMap<string, InstallationRow>;
  /** The parts that have not answered this time. */
  waiting: ReadonlySet<string>;
  problem: string;
}

const NOTHING: Checked = { parts: null, rows: new Map(), waiting: new Set(), problem: '' };

/** `state` with the answer of a part in it. */
function answered(state: Checked, id: string, answer: InstallationRow | { error: string }): Checked {
  const waiting = new Set(state.waiting);
  waiting.delete(id);
  return 'error' in answer ? { ...state, waiting, problem: answer.error } : { ...state, waiting, rows: new Map(state.rows).set(id, answer) };
}

/** What was found so far, and the check, which asks each part on its own. `only`: the parts to look at, a list that stays the same one; all of them without it. */
export function useInstallation(only?: readonly string[]): { checked: Checked; check: () => Promise<void> } {
  const [checked, setChecked] = React.useState(NOTHING);
  const check = React.useCallback(async () => {
    const all = await installationApi()?.getInstallationParts?.();
    if (!all) return;
    if ('error' in all) {
      setChecked((before) => ({ ...before, problem: all.error }));
      return;
    }
    const parts = only ? all.filter(({ id }) => only.includes(id)) : all;
    setChecked((before) => ({ ...before, parts, waiting: new Set(parts.map(({ id }) => id)), problem: '' }));
    await Promise.all(
      parts.map(async ({ id }) => {
        const answer = await window.api.checkInstallationPart(id);
        setChecked((before) => answered(before, id, answer));
      }),
    );
  }, [only]);
  return { checked, check };
}

const MARKS: Readonly<Record<string, string>> = { ok: 'M5 12.5l4.5 4.5L19 7.5', fix: 'M12 5v8.5M12 18.5v.5', unknown: 'M8.5 8.5a3.5 3.5 0 1 1 5 3.2c-1 .5-1.5 1.2-1.5 2.3M12 18.5v.5' };
const DASH = 'M7 12h10';

export function StateMark({ state }: Readonly<{ state: string }>) {
  return (
    <svg className="inst-mark" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={MARKS[state] ?? DASH} />
    </svg>
  );
}

export function Command({ label, command }: Readonly<{ label: string; command: string }>) {
  const [copied, setCopied] = React.useState('');
  const copy = async (): Promise<void> => {
    await window.api.writeClipboard(command);
    setCopied(command);
  };
  return (
    <div className="inst-command">
      <code>{command}</code>
      <button
        type="button"
        className="settings-check-updates-btn"
        aria-label={`Copy the command for ${label}`}
        onClick={() => {
          void copy();
        }}
      >
        {copied === command ? 'Copied' : 'Copy'}
      </button>
      <span className="inst-told" role="status">
        {copied === command ? `Copied: the command for ${label}.` : ''}
      </span>
    </div>
  );
}
