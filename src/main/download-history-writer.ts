// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The activity history written into a file chosen by whoever asks, not by the system's dialog: activity/ipc.ts offers how
// it writes one, remote-downloads.ts asks for it for a paired device.

/** Writes the history a request asks for into the file `fileFor` names: { saved } or { error }. */
export type HistoryWriter = (projectId: string, request: unknown, fileFor: (name: string) => string) => unknown;

let writer: HistoryWriter | null = null;

const offerHistoryWriter = (offered: HistoryWriter): void => {
  writer = offered;
};
const historyWriter = (): HistoryWriter | null => writer;

export { offerHistoryWriter, historyWriter };
