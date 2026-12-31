// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The work that goes on with nobody there, for a paired device: the window's handlers (agents/unattended-ipc.ts).
// 'continue-at-reset' and 'send-back-pull-request' bring a session words: remote-typing.ts holds them back from one that
// may use the screen. Devices hear 'unattended-changed'.

import { allow, allowEvent } from './remote-api';
import { isCount, isHandOver, isId, isNightChange, isUnattendedSettings, isUrl } from './remote-agents-checks';

allow('get-unattended-settings');
allow('save-unattended-settings', [isUnattendedSettings]);
allow('get-agent-usage', [isId]);
allow('set-agent-weekly-limit', [isId, isCount]);
allow('get-unattended-state');
allow('cancel-session-wait', [isId]);
allow('get-continue-at', [isId]);
allow('continue-at-reset', [isId]);
allow('get-hand-over-choices', [isId]);
allow('hand-over-tonight', [isHandOver]);
allow('change-night-item', [isId, isNightChange]);
allow('cancel-night-item', [isId]);
allow('send-back-pull-request', [isId, isUrl]);
allow('get-morning-summary');
allowEvent('unattended-changed');
