// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The check of the installation (Settings › Application › Installation): what the computer says of each part Axiboard
// works with, and the words both apps show it in. The computer writes the texts of a row (src/main/installation), so a
// phone shows a part added after it too.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.

/**
 * How a part is: in order, to be put right, missing or off where nothing needs it, or not for this computer.
 */
type InstallationState = 'ok' | 'fix' | 'optional' | 'unavailable';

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

const STATE_LABELS: ReadonlyMap<string, string> = new Map(Object.entries({
  ok: 'In order', fix: 'Needs attention', optional: 'Optional', unavailable: 'Not on this computer',
} satisfies Record<InstallationState, string>));

/** The state in words; one this app does not know is said as it came. */
const stateLabel = (state: string): string => STATE_LABELS.get(state) ?? state;

/** Which copy it is: "2.94.0, comes with Axiboard"; nothing when neither is known. */
function copyText({ version, source }: Pick<InstallationRow, 'version' | 'source'>): string {
  const from = source === undefined ? '' : { app: 'comes with Axiboard', installed: 'installed on the computer' }[source];
  return [version ?? '', from].filter(Boolean).join(', ');
}

/** All of it at a glance: `rows` are the answers so far, of `total` parts. */
function installationSummary(rows: readonly InstallationRow[], total: number): string {
  const wrong = rows.filter(({ state }) => state === 'fix').map(({ label }) => label);
  const found = wrong.length === 1 ? `1 thing needs attention: ${wrong[0]}.` : `${wrong.length} things need attention: ${wrong.join(', ')}.`;
  const isOver = rows.length >= total;
  if (isOver) return wrong.length > 0 ? found : 'Everything is in order.';
  const progress = `Checking… ${rows.length} of ${total}.`;
  return wrong.length > 0 ? `${progress} ${found}` : progress;
}

export { INSTALLATION_HELP, copyText, installationSummary, stateLabel };
export type { InstallationFinding, InstallationPart, InstallationRow, InstallationState };
