// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › Application › Installation: whether what Axiboard works with on this computer is in order, and for each
// problem the command to copy (src/main/installation). The checks start when the section first comes into view, not when
// Settings opens, and again with Check again; each row shows as soon as its part answers.
import * as React from 'react';
import { INSTALLATION_HELP, copyText, installationSummary, stateLabel } from '../../../../shared/src/installation';
import type { InstallationPart, InstallationRow } from '../../../../shared/src/installation';
import { useFirstView } from './first-view';
import { Command, StateMark, useInstallation } from './installation-check';
import type { Checked } from './installation-check';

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
