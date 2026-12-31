// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The first step: which coding agents this computer has. It is the check of Settings › Application › Installation
// (src/main/installation) for the agents alone: it asks their version, and installs nothing.
import * as React from 'react';
import type { InstallationRow } from '../../../../shared/src/installation';
import { Command, useInstallation } from '../settings/installation-check';
import type { Checked } from '../settings/installation-check';
import { MarkedRow, StepPage } from './StepPage';
import type { StepState } from './StepPage';

/** As src/main/installation/parts.ts names them. */
const AGENTS = ['claude', 'codex', 'opencode'];

export interface AgentsState extends StepState {
  checked: Checked;
  check: () => void;
}

function lineOf({ parts, waiting, problem }: Checked, working: readonly string[]): string {
  if (problem) return 'Not checked';
  if (!parts || waiting.size > 0) return 'Checking…';
  return working.join(', ') || 'None found';
}

export function useAgents(): AgentsState {
  const { checked, check } = useInstallation(AGENTS);
  const start = React.useCallback(() => {
    void check();
  }, [check]);
  React.useEffect(start, [start]);
  // In the order of the list, whichever answered first.
  const working = (checked.parts ?? []).filter(({ id }) => checked.rows.get(id)?.state === 'ok').map(({ label }) => label);
  return { checked, check: start, line: lineOf(checked, working), isSet: working.length > 0 };
}

/** `isOneThere`: an agent works, so that one that is missing is no problem. */
function Agent({ label, row, isWaiting, isOneThere }: Readonly<{ label: string; row: InstallationRow | undefined; isWaiting: boolean; isOneThere: boolean }>): React.ReactElement {
  if (isWaiting || !row) return <MarkedRow state="waiting" label={label} small="Checking…" />;
  return (
    <MarkedRow state={isOneThere && row.state === 'fix' ? 'optional' : row.state} label={label} small={row.version ?? ''}>
      <div className="settings-description">{row.text}</div>
      {row.command ? <Command label={label} command={row.command} /> : null}
    </MarkedRow>
  );
}

export function AgentsStep({ agents }: Readonly<{ agents: AgentsState }>): React.ReactElement {
  const { check, isSet } = agents;
  const { parts, rows, waiting, problem } = agents.checked;
  const isChecking = waiting.size > 0;
  const isSomeMissing = [...rows.values()].some(({ command }) => command);
  return (
    <StepPage title="Agents on this computer" text="Axiboard runs the coding agents installed here. One is enough to start.">
      {parts?.map(({ id, label }) => (
        <Agent key={id} label={label} row={rows.get(id)} isWaiting={waiting.has(id)} isOneThere={isSet} />
      ))}
      {problem ? (
        <div className="settings-notice" role="alert">
          Not everything could be checked. {problem}
        </div>
      ) : null}
      <div className="settings-field">
        <div className="settings-field-info settings-description">{isSomeMissing ? 'Paste a command in a terminal, then check again.' : 'Installed another one? Check again.'}</div>
        <div className="settings-field-control">
          <button type="button" className="settings-check-updates-btn" aria-disabled={isChecking || undefined} onClick={isChecking ? undefined : check}>
            Check again
          </button>
        </div>
      </div>
    </StepPage>
  );
}
