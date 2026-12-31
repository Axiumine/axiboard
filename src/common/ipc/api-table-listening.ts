// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The members of window.api for the computer's microphone and the engines that
// write what it hears (src/main/ipc/listening.ts, src/common/ipc/listening-api.d.ts).
// Part of API_TABLE (api-table.ts), in a file of its own.

export const LISTENING_TABLE = {
  getListening: { kind: 'invoke', channel: 'get-listening', args: [] },
  onListeningChanged: { kind: 'on', channel: 'listening-changed', args: ['now'] },
  openVoiceCommand: { kind: 'invoke', channel: 'open-voice-command', args: [] },
  closeMicrophone: { kind: 'invoke', channel: 'close-microphone', args: [] },
  openDictation: { kind: 'invoke', channel: 'open-dictation', args: ['request'] },
  endDictation: { kind: 'invoke', channel: 'end-dictation', args: ['id'] },
  putDictated: { kind: 'invoke', channel: 'put-dictated', args: ['sessionId', 'text'] },
  onDictationHeard: { kind: 'on', channel: 'dictation-heard', args: ['event'] },
  // Of the page that has the microphone alone (src/renderer/views/listening).
  getMicrophoneWanted: { kind: 'invoke', channel: 'get-microphone-wanted', args: [] },
  onMicrophoneWanted: { kind: 'on', channel: 'microphone-wanted', args: ['wanted'] },
  sendMicrophoneHeard: { kind: 'send', channel: 'microphone-heard', args: ['samples'] },
  sendMicrophoneLost: { kind: 'send', channel: 'microphone-lost', args: ['why'] },
  sendMicrophoneDevicesChanged: { kind: 'send', channel: 'microphone-devices-changed', args: [] },
  // The engines, for Settings › Voice.
  getSpeech: { kind: 'invoke', channel: 'get-speech', args: [] },
  onSpeechChanged: { kind: 'on', channel: 'speech-changed', args: [] },
  downloadSpeechEngine: { kind: 'invoke', channel: 'download-speech-engine', args: ['id'] },
  cancelSpeechDownload: { kind: 'invoke', channel: 'cancel-speech-download', args: ['id'] },
  deleteSpeechEngine: { kind: 'invoke', channel: 'delete-speech-engine', args: ['id'] },
} as const;
