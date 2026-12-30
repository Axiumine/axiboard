// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What claude-local-commands.ts reads and what it gives.

import type fs from 'fs';

/** The parts of `fs` this module reads with (a fake can stand in for it). */
export type FsImpl = Pick<typeof fs, 'openSync' | 'readSync' | 'closeSync' | 'readFileSync' | 'readdirSync' | 'statSync' | 'existsSync'>;

/** A frontmatter as an object: anything a YAML file can hold. */
export type FrontmatterData = Record<string, unknown>;

/** One command of the user's own, as the catalog shows it. A type, not an interface: it goes where the catalog takes an entry with any field (command-catalog.ts). */
export type LocalEntry = {
  id: string;
  cli: string;
  kind: string;
  command: string;
  name: string;
  inputArgs?: string;
  acceptedValues?: string[];
  description: string;
  outputBehavior?: string;
  source: string;
  origin?: string;
  /** The file on this computer: never part of the catalog, which a phone reads too. */
  file?: string;
  _addedPrefix?: string;
};

export interface ScanOptions {
  source: string;
  origin: (name: string) => string;
  prefix?: string;
  fsImpl: FsImpl;
  skip?: RegExp | null;
}

export interface PluginManifest {
  name?: unknown;
  skills?: unknown;
  commands?: unknown;
}

export interface ActivePlugin {
  key: string;
  name: string;
  dir: string;
  manifest: PluginManifest;
}

export interface PluginInstall {
  scope?: string;
  projectPath?: string;
  installPath?: string;
}

export interface McpSpec {
  url?: string;
  type?: string;
  command?: string;
}
