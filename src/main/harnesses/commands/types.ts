// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The shapes the command catalog's modules share (type-only: nothing of this
// file is in the bundle, so it is not part of the parser hash).

import type { Optional } from '../../../common/maybe';

export type EntryKind = 'slash' | 'cli' | 'flag' | 'skill' | 'custom' | 'mcp' | 'shortcut';
export type EntrySource = 'official-docs' | 'cli-source' | 'cli-completion' | 'project' | 'user' | 'plugin' | 'config';

/** One command of a CLI, as the catalog lists it. */
export type CommandEntry = {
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
  group?: string | undefined;
  docUrl?: string;
};

/** An entry as a parser makes it, before compact(): an optional field may be there with nothing in it. */
export type CommandDraft = Pick<CommandEntry, 'id' | 'cli' | 'kind' | 'command' | 'name' | 'description' | 'source'> & Optional<CommandEntry>;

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
export type CliPart = {
  generatedAt: string;
  parser: string;
  cliVersion?: string;
  sources: Record<string, SnapshotSource>;
  entries: CommandEntry[];
};

/** A part kept from before, as it may have been read from disk: it may lack its sources. */
export type KeptPart = Omit<CliPart, 'sources'> & { sources?: CliPart['sources'] | undefined };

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
  parseDocs: (pages: Pages, options?: { previous?: KeptPart | undefined }) => CommandEntry[];
  sanity: (entries: CommandEntry[]) => string[];
}
