// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › Application › Installation: whether what Axiboard works with on this computer is in order, and for each
// problem the command to copy (src/main/installation). The checks start when the section first comes into view, not when
// Settings opens, and again with Check again; each row shows as soon as its part answers.
import * as React from 'react';
import { INSTALLATION_HELP, copyText, installationSummary, stateLabel } from '../../../../shared/src/installation';
import type { InstallationPart, InstallationRow } from '../../../../shared/src/installation';
import type { InstallationApi } from '../../../common/ipc/installation-api';
import { useFirstView } from './first-view';

/** The part of window.api that is there: the page of an old test has none of it. */
const installationApi = (): Partial<InstallationApi> | undefined => window.api;

interface Checked {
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

/** What was found so far, and the check, which asks each part on its own. */
function useInstallation(): { checked: Checked; check: () => Promise<void> } {
  const [checked, setChecked] = React.useState(NOTHING);
  const check = React.useCallback(async () => {
    const parts = await installationApi()?.getInstallationParts?.();
    if (!parts) return;
    if ('error' in parts) {
      setChecked((before) => ({ ...before, problem: parts.error }));
      return;
    }
    setChecked((before) => ({ ...before, parts, waiting: new Set(parts.map(({ id }) => id)), problem: '' }));
    await Promise.all(
      parts.map(async ({ id }) => {
        const answer = await window.api.checkInstallationPart(id);
        setChecked((before) => answered(before, id, answer));
      }),
    );
  }, []);
  return { checked, check };
}

const MARKS: Readonly<Record<string, string>> = { ok: 'M5 12.5l4.5 4.5L19 7.5', fix: 'M12 5v8.5M12 18.5v.5', unknown: 'M8.5 8.5a3.5 3.5 0 1 1 5 3.2c-1 .5-1.5 1.2-1.5 2.3M12 18.5v.5' };
const DASH = 'M7 12h10';

function StateMark({ state }: Readonly<{ state: string }>) {
  return (
    <svg className="inst-mark" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={MARKS[state] ?? DASH} />
    </svg>
  );
}

function Command({ label, command }: Readonly<{ label: string; command: string }>) {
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

/** What a part said last. */
function Said({ row }: Readonly<{ row: InstallationRow }>) {
  return (
    <>
      <div className="settings-description">{row.text}</div>
      {row.command ? <Command label={row.label} command={row.command} /> : null}
    </>
  );
}

function PartRow({ part, row, isWaiting }: Readonly<{ part: InstallationPart; row: InstallationRow | undefined; isWaiting: boolean }>) {
  const known = row?.state ?? 'unchecked';
  const state = isWaiting ? 'waiting' : known;
  const copy = row ? copyText(row) : '';
  const words = row ? stateLabel(row.state) : 'Not checked';
  return (
    <div className="settings-field inst-row" data-part={part.id} data-state={state} aria-busy={isWaiting}>
      <StateMark state={state} />
      <div className="settings-field-info">
        <span className="settings-label">{part.label}</span>
        {copy ? <span className="inst-copy">{copy}</span> : null}
        {row ? <Said row={row} /> : null}
      </div>
      <div className="settings-field-control inst-state">{isWaiting ? 'Checking…' : words}</div>
    </div>
  );
}

function summaryOf({ parts, rows, waiting, problem }: Checked): string {
  if (problem) return `Not everything could be checked. ${problem}`;
  if (!parts) return 'Not checked yet.';
  // In the order of the list, whatever answered first.
  const answers = parts.map(({ id }) => rows.get(id)).filter((row): row is InstallationRow => row !== undefined && !waiting.has(row.id));
  return installationSummary(answers, parts.length);
}

/** Shows the log, or checks the installation once more (not while it is being checked). */
function HeadButtons({ isChecking, check, showLog }: Readonly<{ isChecking: boolean; check: () => void; showLog: () => Promise<void> }>): React.ReactElement {
  return (
    <div className="settings-field-control">
      <button
        type="button"
        className="settings-check-updates-btn"
        id="sv-show-log"
        onClick={() => {
          void showLog();
        }}
      >
        Show the log
      </button>
      <button type="button" className="settings-check-updates-btn" id="sv-installation-check" aria-disabled={isChecking || undefined} onClick={isChecking ? undefined : check}>
        Check again
      </button>
    </div>
  );
}

export function InstallationSection(): React.ReactElement {
  const section = React.useRef<HTMLDivElement>(null);
  const { checked, check } = useInstallation();
  const [logProblem, setLogProblem] = React.useState('');
  const start = React.useCallback(() => {
    void check();
  }, [check]);
  useFirstView(section, start);
  const isChecking = checked.waiting.size > 0;
  const showLog = async (): Promise<void> => {
    const answer = await window.api.showLog();
    setLogProblem(answer ? `The log could not be shown. ${answer.error}` : '');
  };
  return (
    <div className="settings-section" id="sv-installation" ref={section}>
      <div className="settings-section-title">Installation</div>
      <div className="settings-field inst-head">
        <div className="settings-field-info">
          <span className="settings-label">Check of the installation</span>
          <div className="settings-description" id="sv-installation-summary" role="status">
            {summaryOf(checked)}
          </div>
          <div className="settings-description">{INSTALLATION_HELP}</div>
          {logProblem ? (
            <div className="settings-field-note error" role="alert">
              {logProblem}
            </div>
          ) : null}
        </div>
        <HeadButtons isChecking={isChecking} check={start} showLog={showLog} />
      </div>
      {(checked.parts ?? []).map((part) => (
        <PartRow key={part.id} part={part} row={checked.rows.get(part.id)} isWaiting={checked.waiting.has(part.id)} />
      ))}
    </div>
  );
}
