// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The shapes the Sessions tab's list reads: a session and a folder as the shell keeps them, and what
// the list remembers of the last render (the order of each folder's rows).
/** A session row of the shell's caches (app/shell/state.ts), as far as the list reads it. */
export interface SidebarSession {
  sessionId: string;
  modified?: string | null;
  created?: string | null;
  name?: string | null;
  aiTitle?: string | null;
  summary?: string | null;
  slug?: string | null;
  starred?: number | boolean;
  starTint?: number | null;
  archived?: number | boolean;
  type?: string;
  runtime?: string | null;
  projectPath?: string;
  messageCount?: number;
  scheduleId?: string | null;
  scheduledAt?: string | null;
  agentId?: string | null;
  agentName?: string | null;
  [key: string]: unknown;
}

/** A folder of the Sessions tab (cachedProjects), or the flat list's stand-in for one. */
export interface SidebarFolder {
  projectPath: string;
  sessions: SidebarSession[];
  /** A search matched the folder's name and no session in it. */
  _projectMatchedOnly?: boolean;
  /** The flat list: where each session lives. */
  folderLabels?: Map<string, string>;
  [key: string]: unknown;
}

/** One folder's entry of the shell's `sortedOrder`: the ids of its rows, in order. */
export interface OrderEntry {
  projectPath: string;
  itemIds: string[];
}
