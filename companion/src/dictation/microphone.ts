// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { AudioModule, requestRecordingPermissionsAsync } from 'expo-audio';
import { Linking } from 'react-native';

import { DICTATION_RATE } from '@axiboard/shared/dictation';

import { MicrophoneRefused, type MicrophoneListener } from './model';

// The phone's microphone, its sound as it comes: nothing is recorded in a
// file. On a computer it is microphone.web.ts.

/** Asks for the microphone, the first time it is needed. Rejects with MicrophoneRefused. */
export async function askForMicrophone(): Promise<void> {
  const { granted } = await requestRecordingPermissionsAsync();
  if (!granted) throw new MicrophoneRefused();
}

/** Opens it; what it resolves with closes it. */
export async function openMicrophone({ onSound, onEnded }: MicrophoneListener): Promise<() => void> {
  // eslint-disable-next-line import/namespace -- AudioModule is the native module, an object, which the rule takes for a namespace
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
