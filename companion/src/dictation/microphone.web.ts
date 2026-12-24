// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { DICTATION_RATE } from '@axiboard/shared/dictation';
import { needShell } from '@/shell/shell';

import { MicrophoneRefused, type MicrophoneListener } from './model';

// The microphone in Axiboard Remote: the browser's, as expo-audio gives no
// sound as it comes on the web. A small program of the page's own
// (public/microphone-worklet.js) hands the samples over.

/** The system asks as the microphone is opened. */
export const askForMicrophone = async (): Promise<void> => {};

async function soundOfThisComputer(): Promise<MediaStream> {
  try {
    return await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: false, noiseSuppression: true, autoGainControl: true } });
  } catch (err) {
    const { name } = err as DOMException;
    if (name === 'NotAllowedError') throw new MicrophoneRefused();
    throw new Error(name === 'NotFoundError' ? 'No microphone was found.' : 'The microphone could not be opened: another app may be using it.');
  }
}

export async function openMicrophone({ onSound, onEnded }: MicrophoneListener): Promise<() => void> {
  const stream = await soundOfThisComputer();
  // Chromium brings the sound of any microphone to this rate.
  const context = new AudioContext({ sampleRate: DICTATION_RATE });
  // The microphone does not stay open behind another app, nor in a window that is hidden: its page is not always told that it is.
  const stopWatching = needShell().onFocus((isFocused) => { if (!isFocused) onEnded(); });
  const close = () => {
    stopWatching();
    for (const track of stream.getTracks()) { track.onended = null; track.stop(); }
    void context.close();
  };
  try {
    await context.audioWorklet.addModule('/microphone-worklet.js');
    const samples = new AudioWorkletNode(context, 'microphone', { numberOfOutputs: 0, channelCount: 1, channelCountMode: 'explicit' });
    samples.port.onmessage = ({ data }: MessageEvent<Int16Array>) => onSound(data);
    context.createMediaStreamSource(stream).connect(samples);
    for (const track of stream.getTracks()) track.onended = onEnded;
  } catch (err) {
    close();
    throw err;
  }
  return close;
}

export const openMicrophoneSettings = (): Promise<void> => needShell().openMicrophoneSettings();
