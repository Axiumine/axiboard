// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What open-terminal is told of a terminal, to start it or to show it again.
import type { OtherCli } from '../../../shared/src/other-cli';

interface TerminalRow {
  projectId?: string | null;
  trackId?: string | null;
  otherCli?: OtherCli;
}

/** Where it is listed, and the CLI of the user's that it runs, by its id alone: main has the command. */
export const terminalOptions = ({ projectId, trackId, otherCli }: TerminalRow) => ({ type: 'terminal', projectId: projectId || null, trackId: trackId || null, ...(otherCli && { otherCliId: otherCli.id }) });
