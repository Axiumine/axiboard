// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The squads of agents, the way back to what the app brings, and the JSON files of agents and squads for a paired device:
// each method is the window's handler (agents/squads-ipc.ts). A device picks its own file, so it sends the text of the
// one it reads and is given the text of the one it saves: it names no file of the computer.

import { SQUAD_HOW_MAX, SQUAD_MEMBERS_MAX, SQUAD_NAME_MAX, SQUAD_PART_MAX, SQUAD_PURPOSE_MAX } from '../../shared/src/agent-squads';
import { allow, allowEvent } from './remote-api';
import { isId, isIdOrNull } from './remote-agents-checks';
import { arrayOf, fields, isString, isText, oneOf } from './remote-checks';

/** Under what a frame may carry (remote-server.ts); the whole catalog takes about 2 MB. */
const MOST_TEXT = 8 * 1024 * 1024;

const isMember = fields({ agent: isId, squad: isId, part: isText(SQUAD_PART_MAX) }, ['part']);
const isSquad = fields({ name: isText(SQUAD_NAME_MAX), purpose: isText(SQUAD_PURPOSE_MAX), how: isText(SQUAD_HOW_MAX), members: arrayOf(isMember, SQUAD_MEMBERS_MAX) }, ['name', 'purpose', 'how', 'members']);

allowEvent('agent-squads-changed');
allow('get-agent-squads');
allow('save-agent-squad', [isIdOrNull, isSquad]);
allow('duplicate-agent-squad', [isId]);
allow('delete-agent-squad', [isId]);
allow('restore-agent-squad', [isId]);
allow('restore-default-squads');
allow('get-changed-agents');
allow('restore-default-agent', [isId]);
allow('restore-default-agents');
allow('get-agents-file', [oneOf('agents', 'squads'), isIdOrNull]);
allow('read-agents-file', [isString(MOST_TEXT)]);
allow('import-agents-file', [isId]);
