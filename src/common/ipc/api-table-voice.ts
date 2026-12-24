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
  stopVoiceThinking: { kind: 'invoke', channel: 'stop-voice-thinking', args: [] },
  onVoiceTurnsChanged: { kind: 'on', channel: 'voice-turns-changed', args: ['turns'] },
  // The local model that understands the commands, in Settings › Voice (src/main/ipc/local-model.ts, local-model-api.d.ts).
  getLocalModel: { kind: 'invoke', channel: 'get-local-model', args: [] },
  downloadLocalModel: { kind: 'invoke', channel: 'download-local-model', args: ['name'] },
  cancelLocalModelDownload: { kind: 'invoke', channel: 'cancel-local-model-download', args: [] },
  tryLocalModel: { kind: 'invoke', channel: 'try-local-model', args: [] },
  onLocalModelChanged: { kind: 'on', channel: 'local-model-changed', args: ['state'] },
} as const;
