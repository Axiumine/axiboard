// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What one window of Axiboard Remote passes to the others (share.web.ts). The app on a phone has one memory for all it
// shows, so nothing is to be passed.

import type { Handoffs } from '@/agents/handoff';

export const shareWords = (_sessionId: string, _words: string): void => {};

export const shareAsked = (_text: Handoffs['ask']): void => {};
