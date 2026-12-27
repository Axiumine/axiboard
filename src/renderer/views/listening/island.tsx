// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// listening.html: the page that has the computer's microphone, and the sign
// that it is open (src/main/listening/window.ts).
import { mountIsland } from '../../app/mount';
import { Capture } from './capture';
import { Indicator } from './Indicator';
import { readSamples } from './samples';

export function installListening(): void {
  const { api } = window;
  const capture = new Capture({
    media: navigator.mediaDevices,
    read: readSamples,
    onSamples: (samples) => {
      api.sendMicrophoneHeard(samples);
    },
    onLost: (why) => {
      api.sendMicrophoneLost(why);
    },
    onDevicesChanged: () => {
      api.sendMicrophoneDevicesChanged();
    },
  });
  let isTold = false;
  api.onMicrophoneWanted((wanted) => {
    isTold = true;
    void capture.set(wanted);
  });
  // What was wanted while the page was loading.
  void api.getMicrophoneWanted().then((wanted) => {
    if (wanted && !isTold) void capture.set(wanted);
  });
  const root = document.getElementById('listening');
  if (root) mountIsland(root, <Indicator />);
}
