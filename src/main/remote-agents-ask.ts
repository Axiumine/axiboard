// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Ask an agent, for a paired device: the window's handlers (agents/ask.ts). The answer and the request are given to the
// device as text ('copy'): it puts them in its own box, and the user sends from there.

import { allow } from './remote-api';
import { isAsk, isAskPreview, isCopy, isId } from './remote-agents-checks';

allow('preview-agent-ask', [isAskPreview]);
allow('prepare-agent-ask', [isAsk]);
allow('get-agent-ask-origin', [isId]);
allow('insert-agent-answer', [isId, isCopy]);
allow('insert-agent-request', [isId, isId, isCopy]);
