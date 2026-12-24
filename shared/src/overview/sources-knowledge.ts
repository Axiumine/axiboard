// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// sources-knowledge.ts — what the sources of the project's code graphs give (sources.ts): how the graph of each folder is, and
// what the graphs say of the code. They are the graphs of the Node Knowledge tab.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import type { IndexJob } from '../knowledge-model';

/** The graph of a folder: how large it is, when it was made, and the files that are not in it, or only in part. */
type FolderGraph = { nodes: number; links: number; indexedAt: string | null; leftOut: number; inPart: number; unreadable: number };

type GraphFolder = {
  path: string;
  /** As the Node Knowledge tab calls it. */
  name: string;
  /** Null for a folder without one, or whose graph could not be read. */
  graph: FolderGraph | null;
  /** The last time it was indexed since the app started, or the one that runs. */
  job: Pick<IndexJob, 'state' | 'kind' | 'error'> | null;
  /** Why its graph could not be read. */
  unread?: string;
};

/** The folders the Node Knowledge tab has, the project's own first. */
type GraphsSource = { folders: GraphFolder[] };

type LanguageFiles = { language: string; files: number };
/** `name` is its whole name in the graph. */
type CalledSymbol = { name: string; callers: number };

/** What a graph says of the code: it is the same until the folder is indexed again. */
type FolderCode = {
  path: string;
  name: string;
  /** Which reading of which graph it is of. */
  of: string;
  languages: LanguageFiles[];
  /** The most called first. */
  called: CalledSymbol[];
};

type ArchitectureSource = {
  /** The folders that have a graph. One that is a worktree of another folder here is left out: it is the same code. */
  folders: FolderCode[];
  /** The graphs that could not be read now: what `folders` has of them is from before. */
  unread: { path: string; name: string; message: string }[];
};

export type { ArchitectureSource, CalledSymbol, FolderCode, FolderGraph, GraphFolder, GraphsSource, LanguageFiles };
