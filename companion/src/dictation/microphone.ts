// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Linking } from 'react-native';

import { DICTATION_RATE } from '@axiboard/shared/dictation';

import { MicrophoneRefused, type MicrophoneListener } from './model';

// The phone's microphone, its sound as it comes: nothing is recorded in a
// file. On a computer it is microphone.web.ts. Nearly every screen has a field
// with a microphone: the system's audio is loaded as one is first opened.
const audio = () => require('expo-audio') as typeof import('expo-audio'); // eslint-disable-line @typescript-eslint/no-require-imports -- a late load, which Jest has only this way

/** Asks for the microphone, the first time it is needed. Rejects with MicrophoneRefused. */
export async function askForMicrophone(): Promise<void> {
  const { requestRecordingPermissionsAsync } = audio();
  const { granted } = await requestRecordingPermissionsAsync();
  if (!granted) throw new MicrophoneRefused();
}

/** Opens it; what it resolves with closes it. */
export async function openMicrophone({ onSound, onEnded }: MicrophoneListener): Promise<() => void> {
  const { AudioModule } = audio();
  const stream = new AudioModule.AudioStream({ sampleRate: DICTATION_RATE, channels: 1, encoding: 'int16' });
  const listening = [
    stream.addListener('audioStreamBuffer', ({ data }) => onSound(new Int16Array(data))),
    stream.addListener('audioStreamStatus', ({ isStreaming }) => {
      if (!isStreaming) onEnded();
    }),
  ];
  const close = () => {
    for (const one of listening) one.remove();
    stream.stop();
    stream.release();
  };
  try {
    await stream.start();
    // Android may give another rate where the phone has not this one, which it must have.
    if (stream.sampleRate !== DICTATION_RATE) throw new Error('This microphone does not give the sound that dictation needs.');
  } catch (err) {
    close();
    throw err;
  }
  return close;
}

/** The settings of the app in the system, with its permissions. */
export const openMicrophoneSettings = (): Promise<void> => Linking.openSettings();
