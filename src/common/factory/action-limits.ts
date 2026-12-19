// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How much a request to the factory may carry. The phone's checks (src/main/remote-factory.ts), the Factory tab's handler
// (src/main/factory/ipc.ts) and the proposals of Ask the factory (src/main/factory/ask.ts) all read these, so that a
// proposal the factory offers is one the phone is allowed to send.

export const ACTION_LIMITS = {
  /** Work item keys in one request to queue work. */
  keys: 50,
  /** Characters of one work item key. */
  key: 300,
  /** Characters of the words of an answer or of feedback. */
  text: 10000,
  /** Characters of the reason of a rejection. */
  reason: 2000,
  /** Characters of a question to the factory. */
  question: 2000,
} as const;
