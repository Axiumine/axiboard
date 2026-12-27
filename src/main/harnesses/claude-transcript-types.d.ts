// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What harnesses/claude.ts reads of a transcript.

import type { Stats } from 'node:fs';

/** One transcript as it is being read. */
export interface Reading {
  sessionId: string;
  filePath: string;
  folder: string;
  projectPath: string | null;
  stat: Stats;
  headHash: string;
}

/** One block of a message's content array. */
export interface ContentBlock {
  type?: string;
  text?: unknown;
}

/** One line of a Claude transcript, as far as this file reads it. */
export interface TranscriptEntry {
  type?: string;
  role?: string;
  cwd?: string;
  timestamp?: string;
  slug?: string;
  customTitle?: string;
  aiTitle?: string;
  prUrl?: string;
  forkedFrom?: { sessionId?: string } | null;
  message?: string | { content?: string | (ContentBlock | null)[] } | null;
}

/** What readLaunchSignals reads out of the head of a transcript. */
export interface LaunchSignals {
  sessionId: string;
  originator: null;
  forkedFrom: string | null;
  cwd: string | null;
  startedAt: string | null;
  isSubagent: boolean;
}

/** The metadata accumulated while a transcript is scanned. */
export interface ParseState {
  summary: string;
  messageCount: number;
  textParts: string[];
  windows: { head: string[]; tail: string[] };
  slug: string | null;
  customTitle: string | null;
  aiTitle: string | null;
  firstTimestamp: string | null;
  lastTimestamp: string | null;
  /** What this reading found: those of before are kept (session-pull-requests.ts). */
  pullRequests: Set<string>;
}
