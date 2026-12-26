// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The members of window.api for the voice's board (src/main/ipc/voice-plan.ts,
// voice-plan-api.d.ts). Part of API_TABLE (api-table.ts), in a file of its own.

export const VOICE_PLAN_TABLE = {
  getVoiceBoard: { kind: 'invoke', channel: 'get-voice-board', args: [] },
  onVoiceBoardChanged: { kind: 'on', channel: 'voice-board-changed', args: ['board'] },
  voicePlanInSight: { kind: 'invoke', channel: 'voice-plan-in-sight', args: ['exact', 'isInSight'] },
  approveVoicePlan: { kind: 'invoke', channel: 'approve-voice-plan', args: ['exact', 'mode'] },
  actOnVoicePlan: { kind: 'invoke', channel: 'act-on-voice-plan', args: ['act'] },
  getVoiceThinkers: { kind: 'invoke', channel: 'get-voice-thinkers', args: [] },
  onVoiceThinkersChanged: { kind: 'on', channel: 'voice-thinkers-changed', args: ['allowed'] },
  disallowVoiceThinker: { kind: 'invoke', channel: 'disallow-voice-thinker', args: ['provider'] },
} as const;
