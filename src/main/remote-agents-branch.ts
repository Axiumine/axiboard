// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The checks of a session's branch, who changed a file and the conflicts for a paired device: the window's handlers
// (checks/ipc.ts). The findings are given as text ('copy'), never typed; a proof runs only the command it showed.

import { allow } from './remote-api';
import { isCommand, isCopy, isId, isOptionalPath, isPath } from './remote-agents-checks';

allow('get-branch-report', [isId, isOptionalPath]);
allow('draft-branch-findings', [isId, isCopy, isOptionalPath]);
allow('prepare-red-proof', [isId, isOptionalPath]);
allow('run-red-proof', [isId, isCommand, isOptionalPath]);
allow('cancel-red-proof');
allow('get-file-sessions', [isPath]);
allow('get-agent-experience', [isId]);
allow('get-file-conflicts');
