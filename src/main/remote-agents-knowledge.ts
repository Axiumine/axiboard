// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The memory, skills and actions of the agents for a paired device, and the facts about them: each method is the window's
// handler (agents/knowledge-ipc.ts, facts-ipc.ts). A skill is copied, and a memory moved to a file, only from and to
// what the computer listed itself.

import { allow } from './remote-api';
import { isActionDraft, isBool, isCount, isFileOrNull, isFileText, isId, isIdOrNull, isLearning, isMemoryChange, isMemoryDraft, isPath, isSkillDraft, isSkillPaths, isSkillSeen } from './remote-agents-checks';

allow('get-agent-memory', [isId]);
allow('add-agent-memory', [isId, isMemoryDraft]);
allow('change-agent-memory', [isId, isMemoryChange]);
allow('decide-agent-memory', [isId, isBool]);
allow('remove-agent-memory', [isId]);
allow('get-agent-skills', [isId]);
allow('save-agent-skill', [isId, isSkillDraft]);
allow('decide-agent-skill', [isId, isBool, isSkillSeen]);
allow('set-agent-skill-on', [isId, isBool]);
allow('remove-agent-skill', [isId]);
allow('get-importable-skills', [isIdOrNull]);
allow('import-agent-skills', [isId, isSkillPaths]);
allow('get-agent-actions', [isIdOrNull]);
allow('save-agent-action', [isId, isActionDraft]);
allow('remove-agent-action', [isId]);
allow('move-agent-action', [isId, isCount]);
allow('get-agent-repositories');
allow('check-agent-memory', [isId]);
allow('verify-agent-memory', [isId, isBool]);
allow('get-agent-memory-move', [isId, isFileOrNull]);
allow('move-agent-memory', [isId, isPath, isFileText]);
allow('get-agent-learnings', [isId]);
allow('propose-agent-note', [isId, isLearning]);
allow('get-invalid-references', [isId]);
