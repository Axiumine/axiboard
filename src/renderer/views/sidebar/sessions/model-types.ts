// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The data the Sessions tab's React tree draws; model.ts makes it and gives these types on.
import type { OrderEntry, SidebarFolder, SidebarSession } from '../types';

// ---- what a row, a group and a list show ----

/** A session row: everything the element of buildSessionItem held. */
export interface SessionRowData {
  kind: 'session';
  /** 'si-<sessionId>'. */
  id: string;
  sessionId: string;
  /** The record the row was made from (the folder's, not necessarily sessionMap's). */
  session: SidebarSession;
  /** The row's classes, without `active`. */
  className: string;
  active: boolean;
  /** Where the flat list says the row lives. */
  folderLabel: string;
  title: string;
  starred: boolean;
  pinTitle: string;
  pinColor: string;
  starHtml: string;
  markTitle: string;
  markIconHtml: string;
  /** While searching, an X leaves the row out. */
  leaveOut: boolean;
  timeTitle: string;
  timeText: string;
  scheduleChipHtml: string | null;
  launchChipHtml: string | null;
  archiveButton: boolean;
  archiveTitle: string;
  forkButton: boolean;
  unreadTitle: string;
  unreadIconHtml: string;
  dismissible: boolean;
  stopTitle: string;
  /** The project the session belongs to (its name is the span's text; may be empty). */
  owner: { name: string } | null;
  folder: { text: string; title: string } | null;
  /** The tag of its track, as markup; '' in none. */
  trackHtml: string;
  /** The memory element as the shell painted it (app/shell/status-bar.ts): its attributes (as props) and text. */
  ram: { props: Record<string, unknown>; text: string };
}

/** A group of sessions sharing a slug (two or more). */
export interface SlugGroupData {
  kind: 'slug';
  /** 'slug-<slug>'. */
  id: string;
  /** The group starts open (its id is saved as expanded). */
  expanded: boolean;
  hasPromoted: boolean;
  name: string;
  hasRunning: boolean;
  countText: string;
  timeText: string;
  folder: string;
  /** With a running session: the running rows, then "+ N more" and the rest. */
  promoted: SessionRowData[];
  rest: SessionRowData[];
  /** Without one: every row. */
  all: SessionRowData[];
  /** The rows in the order they are on screen (the archive button goes through them). */
  ordered: SessionRowData[];
}

export type ItemData = SessionRowData | SlugGroupData;

/** The `element` of a render item while it is ordered and cut: its id (what the order is kept by) and what it is made of; `hydrate` makes the row or group from it. */
export type ItemElement = { id: string; kind: 'session'; session: SidebarSession; folderLabel: string } | { id: string; kind: 'slug'; slug: string; sessions: SidebarSession[]; labelOf: (session: SidebarSession) => string };

/** A list of rows: a folder's, a worktree's or the flat list's. */
export interface ListHeading {
  title: string;
  count: number;
}

export interface SessionsListData {
  /** 'sessions-<folder id>'. */
  id: string;
  folderKey: string;
  kind: 'folder' | 'worktree' | 'agent' | 'flat';
  visible: ItemData[];
  older: ItemData[];
  /** The heading over an item of either list, by the item's id; none in a list that is not grouped. */
  headings?: Record<string, ListHeading>;
  /** The sessions in the older rows that are not archived: the toggle's number. */
  olderCount: number;
  /** Every session row in the older list, in order. */
  olderRows: SessionRowData[];
}

/** An agent with the sessions it is at work in, or the sessions of none. */
export interface AgentData {
  id: string;
  /** Null for the sessions of no agent. */
  agentId: string | null;
  /** The name its sessions kept; the header shows the one it has now. */
  name: string;
  collapsed: boolean;
  list: SessionsListData;
}

/** A Claude worktree under its folder. */
export interface WorktreeData {
  project: SidebarFolder;
  /** The folder id of the worktree. */
  id: string;
  name: string;
  taskButtonHtml: string | null;
  collapsed: boolean;
  list: SessionsListData;
}

/** A folder with its header buttons, its list and its worktrees. */
export interface FolderData {
  project: SidebarFolder;
  id: string;
  title: string;
  shortName: string;
  inProject: boolean;
  branchMark: boolean;
  taskButtonHtml: string | null;
  scheduleButtonHtml: string;
  collapsed: boolean;
  list: SessionsListData;
  worktrees: WorktreeData[];
}

export interface SessionsModel {
  /** The folders (grouped by folders), or null for the other lists. */
  folders: FolderData[] | null;
  flat: SessionsListData | null;
  /** The agents, for the list by agent. */
  agents?: AgentData[];
  sortedOrder: OrderEntry[];
  /** Every session of the lists shown. */
  shown: SidebarSession[];
  /** The ids of every row and group on screen. */
  ids: Set<string>;
  /** The key of every collapsible header, group and older list on screen. */
  keys: Set<string>;
}
