// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The catalog of ready agents for a paired device, and the files a skill brings: each method is the window's handler
// (agents/catalog-ipc.ts). They read what came with the app; 'adopt-catalog-agent' makes one of it the user's.
// 'get-session-agents' has those a session can be asked for with an `@` (agents/mentions.ts).

import { allow } from './remote-api';
import { isBool, isId } from './remote-agents-checks';

allow('get-session-agents', [isId]);
allow('get-agent-catalog');
allow('get-catalog-agent', [isId]);
allow('get-catalog-skill', [isId]);
allow('get-catalog-skill-file', [isId, isId]);
allow('adopt-catalog-agent', [isId]);
allow('get-agent-skill-file', [isId, isId, isBool]);
