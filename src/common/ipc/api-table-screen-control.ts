// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The members of window.api for the frame that shows what Axiboard does with
// the mouse and the keyboard (src/main/ipc/screen-control.ts,
// src/common/ipc/screen-control-api.d.ts), and for the phones that may say yes
// to the screen (src/main/app/screen-yes-wiring.ts). Part of API_TABLE
// (api-table.ts), in a file of its own.

export const SCREEN_CONTROL_TABLE = {
  getScreenControl: { kind: 'invoke', channel: 'get-screen-control', args: [] },
  onScreenControlChanged: { kind: 'on', channel: 'screen-control-changed', args: ['now'] },
  askScreenControl: { kind: 'invoke', channel: 'ask-screen-control', args: ['what'] },
  getScreenPhones: { kind: 'invoke', channel: 'get-screen-phones', args: [] },
  removeScreenPhone: { kind: 'invoke', channel: 'remove-screen-phone', args: ['id'] },
} as const;
