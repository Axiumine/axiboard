// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The check of the installation (Settings › Application › Installation): what the computer says of each part Axiboard
// works with, and the words both apps show it in. The computer writes the texts of a row (src/main/installation), so a
// phone shows a part added after it too.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.

/**
 * How a part is: in order, to be put right, not known, missing or off where nothing needs it, or not for this computer.
 * `unknown` is for what the computer cannot tell: a wrong verdict is worse than none.
 */
type InstallationState = 'ok' | 'fix' | 'unknown' | 'optional' | 'unavailable';

/** A part that can be checked. */
interface InstallationPart {
  id: string;
  label: string;
}

/** What a check found. It never has a token, an account, an address of the computer or a folder of the user. */
interface InstallationFinding {
  state: InstallationState;
  /** What it means for the user, in a sentence or two. */
  text: string;
  version?: string;
  /** The copy that comes with Axiboard, or one installed on the computer. */
  source?: 'app' | 'installed';
  /** What to run in a terminal. Axiboard shows it and never runs it. */
  command?: string;
}

type InstallationRow = InstallationPart & InstallationFinding;

const INSTALLATION_HELP = 'What Axiboard works with on this computer. The commands are for you to copy into a terminal: Axiboard never runs them.';

const STATE_LABELS: ReadonlyMap<string, string> = new Map(
  Object.entries({
    ok: 'In order',
    fix: 'Needs attention',
    unknown: 'Not known',
    optional: 'Optional',
    unavailable: 'Not on this computer',
  } satisfies Record<InstallationState, string>),
);

/** The state in words; one this app does not know is said as it came. */
const stateLabel = (state: string): string => STATE_LABELS.get(state) ?? state;

/** Which copy it is: "2.94.0, comes with Axiboard"; nothing when neither is known. */
function copyText({ version, source }: Pick<InstallationRow, 'version' | 'source'>): string {
  const from = source === undefined ? '' : { app: 'comes with Axiboard', installed: 'installed on the computer' }[source];
  return [version ?? '', from].filter(Boolean).join(', ');
}

const labelsOf = (rows: readonly InstallationRow[], wanted: InstallationState): string[] => rows.filter(({ state }) => state === wanted).map(({ label }) => label);

/** The problems among `rows`, by name; nothing when there are none. */
function problemsIn(rows: readonly InstallationRow[]): string {
  const wrong = labelsOf(rows, 'fix');
  if (wrong.length === 0) return '';
  const count = wrong.length === 1 ? '1 thing needs' : `${wrong.length} things need`;
  return `${count} attention: ${wrong.join(', ')}.`;
}

/** All of it at a glance: `rows` are the answers so far, of `total` parts. */
function installationSummary(rows: readonly InstallationRow[], total: number): string {
  const problems = problemsIn(rows);
  if (rows.length < total) return [`Checking… ${rows.length} of ${total}.`, problems].filter(Boolean).join(' ');
  const unknown = labelsOf(rows, 'unknown');
  if (unknown.length === 0) return problems || 'Everything is in order.';
  return `${problems || 'No problem found.'} Not known: ${unknown.join(', ')}.`;
}

/** What a row says of its state, while it is checked and before it ever was. */
function partStateText(row: Pick<InstallationRow, 'state'> | undefined, isWaiting: boolean): string {
  if (isWaiting) return 'Checking…';
  return row ? stateLabel(row.state) : 'Not checked';
}

/** The summary of parts as they are now: one being checked again does not count yet. */
function summaryOfParts(parts: readonly { row: InstallationRow | undefined; isWaiting: boolean }[]): string {
  return installationSummary(
    parts.flatMap(({ row, isWaiting }) => (row && !isWaiting ? [row] : [])),
    parts.length,
  );
}

const notChecked = (problem: string): string => `Not everything could be checked. ${problem}`;

export { INSTALLATION_HELP, copyText, installationSummary, notChecked, partStateText, stateLabel, summaryOfParts };
export type { InstallationFinding, InstallationPart, InstallationRow, InstallationState };
