// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The shapes the command catalog's modules share (type-only: nothing of this
// file is in the bundle, so it is not part of the parser hash).

export type EntryKind = 'slash' | 'cli' | 'flag' | 'skill' | 'custom' | 'mcp' | 'shortcut';
export type EntrySource = 'official-docs' | 'cli-source' | 'cli-completion' | 'project' | 'user' | 'plugin' | 'config';

/** One command of a CLI, as the catalog lists it. */
export interface CommandEntry {
  id: string;
  cli: string;
  kind: EntryKind;
  command: string;
  name: string;
  description: string;
  source: EntrySource;
  aliases?: string[];
  inputArgs?: string;
  argsRequired?: boolean;
  acceptedValues?: string[];
  outputBehavior?: string;
  example?: string;
  requires?: string;
  bundled?: string;
  flags?: string[];
  group?: string;
  docUrl?: string;
}

/** A page a CLI's module reads: a url (`{tag}` filled in by tagFor), or the output of a command run by the build only. */
export interface SourceSpec {
  id: string;
  url?: string;
  run?: string[];
  buildOnly?: boolean;
}

/** The pages given to parseDocs, by source id. */
export type Pages = Record<string, string>;

/** One source of a CLI's part of the snapshot. */
export interface SnapshotSource {
  url?: string;
  run?: string;
  sha256: string;
  lastModified?: string;
}

/** One CLI's part of the snapshot. */
export interface CliPart {
  generatedAt: string;
  parser: string;
  cliVersion?: string;
  sources: Record<string, SnapshotSource>;
  entries: CommandEntry[];
}

/** Which of the flag groups a slash command is in. */
export type CommandFlags = Record<string, string[]>;

/** What a CLI's module (claude.ts, codex.ts, opencode.ts) exports for the catalog. */
export interface CliModule {
  id: string;
  SOURCES: SourceSpec[];
  COMMAND_FLAGS: CommandFlags;
  VERSION_COMMAND?: string[];
  tagFor?: (version: string) => string;
  flaggedNames: () => string[];
  parseDocs: (pages: Pages, options?: { previous?: CliPart }) => CommandEntry[];
  sanity: (entries: CommandEntry[]) => string[];
}
