// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The members of window.api for the voice. Part of API_TABLE (api-table.ts), in a file of its own.

export const VOICE_TABLE = {
  // A command of the app that the main process asks for (src/main/app/app-commands.ts, src/common/ipc/voice-api.d.ts).
  onAppCommandAsked: { kind: 'on', channel: 'app-command-asked', args: ['id', 'command'] },
  answerAppCommand: { kind: 'send', channel: 'answer-app-command', args: ['id', 'isDone'] },
  // What is said and typed to the voice, and what came of it (src/main/ipc/voice.ts).
  openVoiceWindow: { kind: 'invoke', channel: 'open-voice-window', args: [] },
  getVoiceTurns: { kind: 'invoke', channel: 'get-voice-turns', args: [] },
  sayToVoice: { kind: 'invoke', channel: 'say-to-voice', args: ['text', 'startedAt'] },
  pickForVoice: { kind: 'invoke', channel: 'pick-for-voice', args: ['turn', 'place'] },
  voiceListInSight: { kind: 'invoke', channel: 'voice-list-in-sight', args: ['turn', 'isInSight'] },
  onVoiceTurnsChanged: { kind: 'on', channel: 'voice-turns-changed', args: ['turns'] },
} as const;
