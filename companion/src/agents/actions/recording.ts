// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Whether a shortcut is being recorded: no action runs meanwhile.

let recording = false;

export const isRecording = (): boolean => recording;

export const setRecording = (on: boolean): void => {
  recording = on;
};
