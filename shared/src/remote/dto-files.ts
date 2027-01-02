// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The shapes the desktop answers for folders, files, transcripts, harnesses and
// a few small project calls (remote-api.js and the remote-* modules): JSON, as
// call() sends it, so undefined comes as null. Moved from the phone app's modules.

import type { QuickOpenFile } from '../quick-open-match';
import type { SentFile } from '../notifications-model';
import type { Project } from './dto';

/** An answer that says only whether it worked. */
export type OkAnswer = { ok?: boolean; error?: string };

/** list-folders: the folders inside `path`, for the folder browser. */
export type FolderListing = { path: string; parent: string | null; folders: { name: string; path: string }[]; error?: string };

/** list-folder-files: the folders and the files inside `path`, to pick a file. `isCut`: it holds more files than are listed. */
export type FolderFilesListing = { path: string; parent: string | null; folders: { name: string; path: string }[]; files: { name: string; path: string }[]; isCut: boolean };

/** An entry of list-project-directory. */
export type FileEntry = { name: string; relativePath: string; type: 'directory' | 'file' | 'other'; size: number; viewable: boolean; previewType: string | null };

/** list-project-directory. */
export type ProjectDirectoryListing = { ok: boolean; entries?: FileEntry[]; error?: string };

/** Where a file is on the computer: one of the folders the phone may read, and the path inside it. */
export type Place = { root: string; relativePath: string };

/** locate-file: where a path is, with every file it may be when several fit. */
export type LocatedFile = Place & { type: 'file' | 'directory'; choices?: Place[] };

/** read-project-file. `code` says why it could not be read, as Node does (ENOENT: it is not there). */
export type ProjectFile = { ok: boolean; error?: string; code?: string; previewType?: 'text' | 'html' | 'image' | 'pdf' | 'pptx' | 'docx' | 'xlsx'; content?: string; mimeType?: string; base64?: string; version?: string; unreadable?: 'password' | 'damaged' | 'too-large' };

/** watch-open-file: `id` names the file in open-file-changed, and to unwatch-open-file. */
export type FileWatched = { ok: true; id: string } | { ok: false; error: string };
/** find-project-files: those that answer what was typed, the likeliest first, out of `total`. */
export type FoundFiles = { files: QuickOpenFile[]; total: number };

/** A file of the Files tab's lists (get-opened-files): `exists` false for one that is gone, or that does not answer (`unreachable`). */
export type ListedFile = { filePath: string; filename: string; displayPath: string; modified: string | null; exists: boolean; unreachable?: boolean };

/** get-opened-files, and every change of them: the opened files, most recent first, and the pinned files and project groups. */
export type OpenedFilesAnswer = { opened: (ListedFile & { openedAt: string })[]; pinned: ListedFile[]; pinnedProjects: string[] };

/** add-opened-file: the lists with it, and where the file really is. */
export type OpenedFileAdded = (OpenedFilesAnswer & { added: string }) | { error: string };

/** get-sidebar-counts: how many plans there are, and the paths of the opened files, without reading any of them. */
export type SidebarCounts = { plans: number; openedFiles: string[] };

/** An agent file (CLAUDE.md, AGENTS.md, memory…) of get-memories. */
export type MemoryFile = { filename: string; filePath: string; modified: string; displayPath: string; source?: string };

/** get-memories: the agent files of ~/.claude, and those of each project Claude Code knows. */
export type MemoriesAnswer = { global: { files: MemoryFile[] }; projects: { folder: string; projectPath: string | null; shortName: string; files: MemoryFile[] }[] };

/** read-project-file-chunk. */
export type FileChunk = { ok?: boolean; error?: string; size?: number; modified?: number; base64?: string };

/** upload-project-file-chunk. */
export type UploadAnswer = { ok?: boolean; error?: string; relativePath?: string; name?: string };

/** upload-sent-file-chunk: `file` after the last piece, for send-notification to name by its id. */
export type SentUploadAnswer = { ok?: boolean; error?: string; received?: number; file?: SentFile };

/** read-session-tail, read-session-entries and read-session-before. */
export type SessionRead = { entries?: unknown[]; cursor?: number; reset?: boolean; earlier?: number; before?: number; error?: string };

/** One match of search-project-files. `column` is a 0-based UTF-16 offset in the line. */
export type SearchMatch = {
  line: number;
  column: number;
  length: number;
  /** The matched text. */
  text: string;
  /** Up to 60 characters of the line before the match. */
  before: string;
  /** Up to 200 characters after it. */
  after: string;
};

export type SearchFile = { path: string; matches: SearchMatch[] };

/** search-project-files. */
export type SearchResult = {
  ok: boolean;
  error?: string;
  files?: SearchFile[];
  matchCount?: number;
  fileCount?: number;
  /** There are more matches than the ones sent. */
  limitHit?: boolean;
};

/** replace-in-project-files. */
export type ReplaceResult = {
  ok: boolean;
  error?: string;
  replaced?: number;
  files?: number;
  skipped?: { path: string; reason: string }[];
};

/** get-harnesses: a CLI a session can run. */
export type Harness = { id: string; label: string; enabled: boolean };

/** get-project-icon: the picture of a project as a data: URL. */
export type ProjectIcon = { icon: string | null; dataUrl: string | null };

/** detach-project-folder: `dirty` when a worktree has changes and was not removed. */
export type DetachResult = { error?: string; dirty?: boolean };

/** save-session-attachment: the absolute path the file was saved at. */
export type SavedAttachment = { ok?: boolean; path?: string; error?: string };

/** create-project. */
export type CreatedProject = { project: Project };

/** A session that needs you or finished while nobody looked (get-session-alerts). */
export type SessionAlert = {
  sessionId: string;
  kind: 'attention' | 'finished';
  title: string;
  body: string;
  /** A change waiting for review. */
  diffId?: string;
  /** The project whose agent setup changed, on the warning about it. */
  setup?: string;
  /** The agent profile and the tab it is about, as `<id>/<tab>`, on what was sent of an agent. */
  agent?: string;
  /** When the computer raised it: the same alert has the same time. */
  at?: number;
  /**
   * Its own line in the notification centre, when an agent sent it (notify_user, or a
   * message to the user): not about the session waiting, so it does not stand or get cleared.
   */
  notificationId?: number;
};
