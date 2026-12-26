// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page globals of views/dialogs/island.ts (legacy dialogs.js's and session-config-form.js's names), for the tests
// that drive a page by them (testing/page-names/README.md): the same names and wrappers the facades had.
import { withReveal } from '../../../../src/renderer/views/sidebar/reveal';
import { mountSessionConfigForm } from '../../../../src/renderer/views/session-config-form/SessionConfigForm';
import { showAddProjectDialog, showNewSessionDialog, showResumeSessionDialog } from '../../../../src/renderer/views/dialogs/dialogs';
import { showNewSessionPopover } from '../../../../src/renderer/views/dialogs/new-session-popover';
import { forkSession, launchTerminalSession, resolveDefaultSessionOptions, runtimeLabel } from '../../../../src/renderer/views/dialogs/session-launch';
import { publishOpenRawTerminalSession } from './session-launch';
import { pageWindow } from '../../publish';

export function installDialogs(target: Record<string, unknown> = pageWindow()): void {
  // SessionConfigForm = { mount }: what the schedule dialog's world stubs.
  target.SessionConfigForm = { mount: mountSessionConfigForm };
  target.resolveDefaultSessionOptions = resolveDefaultSessionOptions;
  target.forkSession = withReveal('forkSession', forkSession);
  target.showNewSessionPopover = showNewSessionPopover;
  // The chain the project and session windows replace (an assignment to the global sets it).
  publishOpenRawTerminalSession(target);
  target.launchTerminalSession = withReveal('launchTerminalSession', launchTerminalSession);
  target.runtimeLabel = runtimeLabel;
  target.showNewSessionDialog = showNewSessionDialog;
  target.showResumeSessionDialog = showResumeSessionDialog;
  target.showAddProjectDialog = showAddProjectDialog;
}
