// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a model is asked so that it proposes something for an agent, for a paired device: the window's handlers
// (agents/learn-ipc.ts). The question is prepared first, so the device shows the whole text before it is sent.

import { allow } from './remote-api';
import { isId, isLearnChoice, isLearnRequest } from './remote-agents-checks';

allow('prepare-agent-learn', [isLearnRequest]);
allow('send-agent-learn', [isId]);
allow('cancel-agent-learn', [isId]);
allow('apply-agent-learn', [isId, isLearnChoice]);
