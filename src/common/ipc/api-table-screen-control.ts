// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The members of window.api for the frame that shows what Axiboard does with
// the mouse and the keyboard (src/main/ipc/screen-control.ts,
// src/common/ipc/screen-control-api.d.ts). Part of API_TABLE (api-table.ts), in a file of its own.

export const SCREEN_CONTROL_TABLE = {
  getScreenControl: { kind: 'invoke', channel: 'get-screen-control', args: [] },
  onScreenControlChanged: { kind: 'on', channel: 'screen-control-changed', args: ['now'] },
  askScreenControl: { kind: 'invoke', channel: 'ask-screen-control', args: ['what'] },
} as const;
