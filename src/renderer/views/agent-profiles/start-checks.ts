// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the user is told before a session of an agent starts (checkAgentStart): what stops it, with the way to where it is
// set right when the window has one, or what to know before going on. Every start of an agent from a window goes through
// startWithChecks.
import { START_ANYWAY, START_FIXES, START_STOPPED_TITLE, START_WARNED_TITLE, startFixLabel, type StartFix } from '../../../../shared/src/agents-actions-text';
import type { AgentPreflight, AgentStartRequest } from '../../../common/ipc/agents-api';
import { projectWindow, sessionWindow } from '../../app/shell/window-mode';
import { openFormDialog, type FormDialogOptions } from '../../ui/form-dialog';
import { alertOnTarget } from '../../ui/overlay-target';
import { escapeHtml } from '../../ui/utils';
import { openAgentPage } from './agents-page';
import { pageAround } from './page-around';

interface Fix {
  label: string;
  open: () => unknown;
}

function openFix(fix: StartFix, profileId: string): void {
  if ('tab' in fix) openAgentPage(profileId, fix.tab);
  else void pageAround.settingsCommands.openSettingsPage(fix.settings);
}

/** The first way to set one of them right; only the main window has the Settings and the agents' pages. */
function fixOf(problems: AgentPreflight['problems'], profileId: string): Fix | null {
  if (projectWindow() || sessionWindow()) return null;
  const found = problems.find((problem) => Object.hasOwn(START_FIXES, problem.code));
  const fix = found && START_FIXES[found.code];
  return fix ? { label: startFixLabel(fix), open: () => openFix(fix, profileId) } : null;
}

const listOf = (texts: readonly string[]): string => texts.map((text) => `<p class="add-project-hint">${escapeHtml(text)}</p>`).join('');

/** Whether the primary button was picked. */
function ask(options: FormDialogOptions, act: () => unknown = () => {}): Promise<boolean> {
  return new Promise((resolve) => {
    const dialog = openFormDialog({
      ...options,
      onSubmit: async () => {
        dialog.close();
        await act();
        resolve(true);
      },
      onCancel: () => resolve(false),
    });
  });
}

async function tellStopped(check: AgentPreflight, profileId: string): Promise<void> {
  const fix = fixOf(check.problems, profileId);
  const bodyHtml = listOf(check.problems.map((problem) => problem.text));
  await ask({ title: START_STOPPED_TITLE, bodyHtml, ...(fix ? { primaryLabel: fix.label, cancelLabel: 'Close' } : { singleButton: true }) }, () => fix?.open());
}

/** The Claude account the folder's options name, as the check before a start takes it. */
export function claudeAccountIn({ claudeConfigDir }: Record<string, unknown>): { claudeConfigDir?: string } {
  return typeof claudeConfigDir === 'string' && claudeConfigDir ? { claudeConfigDir } : {};
}

/**
 * Runs `start` when the session may start: not with a problem that stops it, and after a yes when there is something to
 * know first. Whether it was started.
 */
export async function startWithChecks(request: AgentStartRequest, start: () => unknown): Promise<boolean> {
  const check = await window.api.checkAgentStart(request);
  if ('error' in check) {
    alertOnTarget(check.error);
    return false;
  }
  if (!check.ok) {
    await tellStopped(check, request.profileId);
    return false;
  }
  const warnings = check.problems.map((problem) => problem.text);
  if (warnings.length && !(await ask({ title: START_WARNED_TITLE, bodyHtml: listOf([...warnings, ...check.notes]), primaryLabel: START_ANYWAY }))) return false;
  await start();
  return true;
}
