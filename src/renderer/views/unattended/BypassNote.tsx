// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The line on a session that starts by itself with nothing to stop it, where it is created. It tells and asks nothing: the
// permissions are the user's choice, and they are those the session really gets, as in AskingModeNote.
import type { ReactElement } from 'react';
import { CODEX_APPROVAL_POLICIES, CODEX_SANDBOX_MODES, PERMISSION_MODES } from '../../../../shared/src/session-config';
import { startPermissions, type StartAsked } from './start-permissions';

interface BypassNoteProps extends StartAsked {
  /** It starts from a text that others can write, such as a pull request or what a command prints. */
  fromOthers?: boolean;
}

interface Unchecked {
  line: string;
  /** Nobody is asked and nothing is refused, whatever it does. */
  isFree: boolean;
}

const EVERYTHING = 'it runs everything without asking.';
const labelOf = (choices: readonly { value: string | null; label: string }[], value: string): string => String(choices.find((choice) => choice.value === value)?.label);

function codexUnchecked({ dangerouslySkipPermissions, codexSandbox, codexApproval }: Readonly<Record<string, unknown>>): Unchecked | null {
  if (dangerouslySkipPermissions) return { line: `Codex starts in Bypass Approvals and Sandbox: ${EVERYTHING}`, isFree: true };
  if (codexSandbox !== 'danger-full-access') return null;
  const sandbox = labelOf(CODEX_SANDBOX_MODES, codexSandbox);
  if (codexApproval !== 'never') return { line: `Codex starts in ${sandbox}: it runs with no sandbox.`, isFree: false };
  return { line: `Codex starts in ${sandbox}, ${labelOf(CODEX_APPROVAL_POLICIES, codexApproval)}: ${EVERYTHING}`, isFree: true };
}

/** What nothing would stop in a start of this CLI; null when something would. */
function unchecked(start: StartAsked): Unchecked | null {
  const options = startPermissions(start);
  const isSkipping = !!options.dangerouslySkipPermissions;
  if (start.cli === 'codex') return codexUnchecked(options);
  if (start.cli === 'opencode') return isSkipping ? { line: 'OpenCode starts with Auto-approve Permissions: it does everything that is not denied without asking.', isFree: true } : null;
  if (start.cli !== 'claude' || !(isSkipping || options.permissionMode === 'bypassPermissions')) return null;
  return { line: `Claude starts in ${labelOf(PERMISSION_MODES, 'bypassPermissions')}: ${EVERYTHING}`, isFree: true };
}

export function BypassNote({ fromOthers = false, ...start }: Readonly<BypassNoteProps>): ReactElement | null {
  const found = unchecked(start);
  if (!found) return null;
  return (
    <div className="settings-notice bypass-mode">
      {found.line}
      {fromOthers && found.isFree && ' Others can write what this task starts from, and nothing checks what it does.'}
    </div>
  );
}
