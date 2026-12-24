// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The members of window.api for the voice. Part of API_TABLE (api-table.ts), in a file of its own.

export const VOICE_TABLE = {
  // A command of the app that the main process asks for (src/main/app/app-commands.ts, src/common/ipc/voice-api.d.ts).
  onAppCommandAsked: { kind: 'on', channel: 'app-command-asked', args: ['id', 'command'] },
  answerAppCommand: { kind: 'send', channel: 'answer-app-command', args: ['id', 'isDone'] },
} as const;
