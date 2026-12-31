// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The profiles of the agents for a paired device: their settings, versions, sessions, templates, tool sets, context and
// defaults. A device does what the Agents section does; each method is the window's handler (agents/ipc*.ts).

import { allow } from './remote-api';
import { isAgentDraft, isAgentStatus, isCount, isDefaultScope, isId, isIdOrNull, isNewAgent } from './remote-agents-checks';

allow('get-agent-profiles');
allow('get-agent-profile', [isId]);
allow('create-agent-profile', [isNewAgent]);
allow('update-agent-profile', [isId, isAgentDraft]);
allow('approve-agent-profile', [isId]);
allow('duplicate-agent-profile', [isId]);
allow('set-agent-profile-status', [isId, isAgentStatus]);
allow('move-agent-profile', [isId, isCount]);
allow('reset-agent-profile', [isId]);
allow('delete-agent-profile', [isId]);
allow('get-agent-revisions', [isId]);
allow('restore-agent-revision', [isId, isCount]);
allow('get-agent-sessions', [isId, isCount]);
allow('get-agent-templates');
allow('get-agent-tool-sets');
allow('get-agent-context', [isId, isIdOrNull]);
allow('set-agent-default', [isDefaultScope, isId, isIdOrNull]);
