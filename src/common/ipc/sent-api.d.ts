// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { SendAnswer, SendTarget, SendTo } from '../../../shared/src/send-model';

/** A file of this computer to send: chosen in the system's dialog, or dropped on the page. */
export interface PickedFile {
  path: string;
  name: string;
  size: number;
  /** Why it cannot be sent; '' when it can. */
  problem: string;
}

/** Where a file that was sent here was saved, or why it was not. */
export type SavedSentFile = { saved: string } | { canceled: true } | { error: string };

/** The part of window.api for Send (src/main/ipc/sent.ts; types.ts has the rest). */
export interface SentApi {
  /** The paired devices. */
  getSendTargets(): Promise<SendTarget[]>;
  /** The system's dialog; none when it is closed without a choice. */
  chooseFilesToSend(): Promise<PickedFile[]>;
  describeFilesToSend(paths: string[]): Promise<PickedFile[]>;
  sendNotification(outgoing: { to: SendTo; text: string; paths: string[] }): Promise<SendAnswer>;
  /** Asks where, then puts a copy there. */
  saveSentFile(id: string): Promise<SavedSentFile>;
}
