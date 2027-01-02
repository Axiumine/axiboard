// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What main answers the calls of window.api (types.d.ts, which names and re-exports them) about files and folders, searches, terminals,
// the Improve prompt window, the code graph and the running sessions.
import type { OtherCli } from '../../../shared/src/other-cli';
import type { ContextUsage, SessionAwaiting, SessionBackground, SessionQuiet } from '../../../shared/src/remote/dto';

/** A file read for a viewer or the Files tab: `content` is its text, or what the viewer of its kind takes. */
export interface FileReadAnswer {
  ok?: boolean;
  error?: string;
  content?: unknown;
  filePath?: string;
  code?: string;
  missing?: boolean;
  version?: string;
}

/** What a save answers; `content` is what a project brief holds once written. */
export interface FileSaveAnswer {
  ok?: boolean;
  error?: string;
  code?: string;
  version?: string;
  content?: unknown;
}

/** What an action on a file or folder of a tree answers. */
export interface FileEntryAnswer {
  ok?: boolean;
  error?: string;
  cancelled?: boolean;
  action?: string;
  relativePath?: string;
  removed?: string[];
  failed?: { rel: string; error: string }[];
  changes?: FileEntryAnswer[];
  projectPath?: string;
  newProjectPath?: string;
  newRelativePath?: string;
  filePath?: string;
  newFilePath?: string;
}

/** One entry of a folder's listing. */
export interface DirEntryAnswer {
  name: string;
  relativePath: string;
  type: string;
  viewable?: boolean;
}
export type DirListingAnswer = { ok: true; entries: DirEntryAnswer[] } | { ok?: false; error?: string };

/** One commit of a file's Timeline (and the uncommitted changes, with no hash). */
export interface TimelineEntryAnswer {
  hash: string | null;
  shortHash?: string;
  subject: string;
  authorName?: string;
  authorEmail?: string;
  date?: number;
  path?: string;
  oldPath?: string;
}
export interface TimelineAnswer {
  ok?: boolean;
  error?: string;
  repoRoot?: string | null;
  uncommitted?: boolean;
  entries?: TimelineEntryAnswer[];
}
export type FileDiffAnswer = { ok: true; oldContent: string; newContent: string; error?: undefined } | { ok?: false; error?: string };
export type FileAtCommitAnswer = { ok: true; content: string; error?: undefined } | { ok?: false; error?: string };

/** What opening a file in an application answers: the application picked, when one was. */
export type OpenWithAnswer = { ok?: boolean; error?: string; appPath?: undefined } | { ok?: boolean; error?: string; appPath: string; appName: string };

/** One match of a search across a folder's files. */
export interface SearchMatchAnswer {
  line: number;
  column: number;
  length: number;
  text: string;
  before: string;
  after: string;
}
export interface SearchFileAnswer {
  path: string;
  matches: SearchMatchAnswer[];
}
export interface SearchFilesAnswer {
  ok?: boolean;
  files?: SearchFileAnswer[];
  limitHit?: boolean;
  timedOut?: boolean;
  cancelled?: boolean;
  error?: string;
}
export interface ReplaceFilesAnswer {
  ok?: boolean;
  error?: string;
  replaced?: number;
  files?: number;
  skipped?: { path: string; reason: string }[];
  timedOut?: boolean;
}

/** What open-terminal answers: `reattached` when the session already ran and its screen is replayed. */
export interface OpenTerminalAnswer {
  ok?: boolean;
  error?: string;
  reattached?: boolean;
  mcpActive?: unknown;
  ideLost?: unknown;
}

/** A session row of the project lists, and the folders and projects that hold them. */
export interface SessionRowAnswer {
  sessionId: string;
  [key: string]: unknown;
}
export interface ProjectRowAnswer {
  projectPath: string;
  sessions: SessionRowAnswer[];
  [key: string]: unknown;
}

/** What stopping a session, a task or one of their processes answers. */
export type StopAnswer = { ok?: boolean; error?: string } | null;

/** One entry of the codex model catalog getCodexModels() answers. */
export interface CodexModelAnswer {
  slug: string;
  label?: string;
  visible?: boolean;
  efforts?: string[];
}

/** A CLI's input box as read from its terminal. */
export type PromptRead = { text: string; confident: boolean; reason?: string | null };

/** What the Improve prompt window holds, as the main window hands it to a window of its own. */
export type ImproverState = {
  sessionId: string;
  cli: string;
  title?: string;
  folder?: string;
  read: PromptRead;
  original: string;
  improved?: string | null;
  mode?: string;
  engine?: string;
  ms?: number;
};

/** What a window of its own asks the main window to put into the session. */
export type ApplyRequest = { sessionId: string; cli: string; how: string; readText: string; readConfident: boolean; text: string };
export interface ProjectTreeAnswer {
  projects: { id: string; name: string; root: string; sessions: SessionRowAnswer[]; [key: string]: unknown }[];
}

/** What a save answers: `code` CHANGED when the file on disk is not the version read, `version` that of the file now. */
export type SaveAnswer = { ok?: boolean; error?: string; code?: string; version?: string } | null | undefined;

/** What lsp-open answers: a session to join, or why there is none (`unavailable`). */
export type LspOpenAnswer =
  | { unavailable?: undefined; sessionId: string; rootUri: string; languageId: string; timeout?: number; state?: string; message?: string; label?: string; projectId?: string; install?: string; error?: string }
  | ({ unavailable: string } & { [K in 'label' | 'message' | 'error' | 'install' | 'command' | 'projectId']?: string | undefined });

/** What the code graph answers to editor-find-definition. */
export interface DefinitionAnswer {
  error?: string;
  message?: string;
  locations: { file: string; line: number; column?: number; name?: string; label?: string }[];
}

/** What the code graph answers to editor-find-usages and editor-find-relatives: 1-based lines and columns; `more` when there are others. */
export interface PlacesAnswer {
  error?: string;
  message?: string;
  more?: boolean;
  locations?: { file: string; line: number; column: number; name: string; label: string; text: string }[];
}

/** What it answers to editor-usage-counts: how many symbols use, and implement, each symbol of the file. */
export interface UsageCountsAnswer {
  error?: string;
  message?: string;
  symbols?: { name: string; line: number; users: number; implementers: number }[];
}

/** A session main runs, as get-session-states describes it. */
export interface SessionStateAnswer {
  sessionId: string;
  exited?: boolean;
  type?: string;
  otherCli?: OtherCli;
  projectPath?: string;
  projectId?: string | null;
  trackId?: string | null;
  runtime?: string;
  busy?: boolean;
  subagents?: unknown;
  context?: ContextUsage;
  quiet?: SessionQuiet;
  awaiting?: SessionAwaiting;
  background?: SessionBackground;
}
