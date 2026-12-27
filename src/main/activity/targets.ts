// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a tool call was aimed at: the command, the file, the pattern, the
// address, the query. It is all that is kept of a call's arguments, with the
// secrets it may carry masked. A tool that is not known keeps its name only.
import { redact } from './redact';
import { isObject } from '../../common/unknown-values';

export const TARGET_MAX = 2000;

type Input = Record<string, unknown>;

const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const joined = (...parts: unknown[]): string => parts.map(text).filter(Boolean).join(' in ');

/** An address without its query, which may carry a token. */
const address = (value: unknown): string => text(value).split(/[?#]/, 1).join('');

const TARGETS: Record<string, (input: Input) => string> = {
  Bash: (input) => withoutDocuments(text(input.command)),
  PowerShell: (input) => text(input.command),
  Monitor: (input) => text(input.command),
  Read: (input) => text(input.file_path),
  Edit: (input) => text(input.file_path),
  MultiEdit: (input) => text(input.file_path),
  Write: (input) => text(input.file_path),
  NotebookEdit: (input) => text(input.notebook_path),
  LS: (input) => text(input.path),
  Grep: (input) => joined(input.pattern, input.path),
  Glob: (input) => joined(input.pattern, input.path),
  WebFetch: (input) => address(input.url),
  WebSearch: (input) => text(input.query),
  Task: (input) => text(input.subagent_type),
  Agent: (input) => text(input.subagent_type),
  Skill: (input) => text(input.skill),
  ToolSearch: (input) => text(input.query),
};

/** The files a patch in Codex's format changes, in its order. */
export function patchedFiles(patch: string): string[] {
  const files = [...patch.matchAll(/^\*\*\* (?:Add|Update|Delete) File: (.+)$/gm)].map(([, file = '']) => file.trim());
  return [...new Set(files)];
}

const cut = (value: string): string => (value.length > TARGET_MAX ? `${value.slice(0, TARGET_MAX - 1)}…` : value);

/** Where a here-document starts, with the word that ends it; `<<<` gives a text in the line itself. */
const DOCUMENT = /(?<!<)<<(?!<)-?\s*["']?(\w+)/;

/** A command without the here-documents it carries, a file or a script: that is what was written, not what was done. */
export function withoutDocuments(command: string): string {
  let end: string | null = null;
  return command
    .split('\n')
    .flatMap((line) => {
      if (end !== null) {
        if (line.trim() !== end) return [];
        end = null;
        return [line];
      }
      end = DOCUMENT.exec(line)?.[1] ?? null;
      return end === null ? [line] : [line, '…'];
    })
    .join('\n');
}

/** More than is kept, as masking makes a text shorter; a script of megabytes is not looked at whole. */
const LOOKED_AT = 4 * TARGET_MAX;

/** A command, a path or an address as it is kept. */
export const keep = (value: string): string => cut(redact(value.trim().slice(0, LOOKED_AT)));

/** What a call was aimed at: one target, or more for a patch of several files. */
export function targetsOf(tool: string, input: unknown): string[] {
  if (tool === 'apply_patch') return patchedFiles(text(input)).map(keep);
  const read = Object.hasOwn(TARGETS, tool) ? TARGETS[tool] : undefined;
  if (!read || !isObject(input)) return [''];
  return [keep(read(input))];
}

/** What goes before a command to say where it runs, and after it to cut what it prints. */
const AROUND = [/^cd [^;&|]+(?:&&|;) ?/, /^export \w+=\S*(?: &&|;| ) ?/, /^[A-Z_]+=\S* /, / ?2>(?:&1|\/dev\/null)$/, / ?\| ?(?:tail|head)(?: -n)? ?-?\d*$/];
const GIST_MAX = 160;

/** A command without where it runs and how its output is cut: what two runs of the same command have in common. */
export function gistOf(command: string): string {
  let gist = command
    .slice(0, 4 * GIST_MAX)
    .replace(/\s+/g, ' ')
    .trim();
  for (let before = ''; before !== gist;) {
    before = gist;
    gist = AROUND.reduce((rest, part) => rest.replace(part, ''), gist).trim();
  }
  return gist.slice(0, GIST_MAX);
}

/** The tools that write a file; a patch is one of them, whatever its CLI calls it. */
export const WRITES: ReadonlySet<string> = new Set(['Edit', 'MultiEdit', 'Write', 'NotebookEdit']);
export const COMMANDS: ReadonlySet<string> = new Set(['Bash', 'PowerShell']);
