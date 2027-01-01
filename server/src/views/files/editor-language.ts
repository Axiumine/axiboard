// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the editor knows of a file's language: its name, as the desktop's status bar says it, and its comments.
import { fileLanguage, findLanguage, LANGUAGE_DATA, type LanguageName } from '@axiboard/shared/code-languages';

export const LANGUAGE_NAMES: readonly LanguageName[] = LANGUAGE_DATA.map(({ name }) => name).toSorted((a, b) => a.localeCompare(b));

/** The language a file opens in: Markdown for one Axiboard does not know, as on the desktop. */
export const languageOf = (path: string): LanguageName => fileLanguage(path);

/** The language a file is coloured as; null for one Axiboard does not know, which stays plain until one is chosen. */
export const colouredAs = (path: string): LanguageName | null => findLanguage(LANGUAGE_DATA, path)?.name ?? null;

interface Comments {
  readonly line?: string;
  readonly block?: readonly [string, string];
}

const SLASHES: Comments = { line: '//', block: ['/*', '*/'] };
const HASH: Comments = { line: '#' };
const DASHES: Comments = { line: '--' };
const TAGS: Comments = { block: ['<!--', '-->'] };
const BRACES: Comments = { block: ['{#', '#}'] };

const FAMILIES: readonly (readonly [Comments, readonly LanguageName[]])[] = [
  [SLASHES, ['JavaScript', 'JSX', 'TypeScript', 'TSX', 'JSON', 'Rust', 'Go', 'Java', 'C++', 'PHP', 'C#', 'SCSS', 'Sass', 'Less', 'Zig', 'Kotlin', 'Scala', 'Dart', 'Objective-C', 'Swift', 'Groovy', 'Cypher']],
  [HASH, ['Python', 'YAML', 'Ruby', 'Shell', 'TOML', 'Dockerfile', 'Elixir', 'Terraform', 'R', 'Julia', 'PowerShell', 'Perl', 'Env']],
  [DASHES, ['SQL', 'Lua', 'Haskell']],
  [TAGS, ['HTML', 'XML', 'Vue', 'Svelte', 'Markdown']],
  [BRACES, ['Liquid', 'Jinja']],
  [{ block: ['/*', '*/'] }, ['CSS']],
  [{ line: '%' }, ['Erlang']],
  [{ line: '//', block: ['(*', '*)'] }, ['F#']],
  [{ block: ['(*', '*)'] }, ['OCaml']],
];

const COMMENTS: ReadonlyMap<LanguageName, Comments> = new Map(FAMILIES.flatMap(([comments, names]) => names.map((name) => [name, comments] as const)));

/** How a language writes a comment; a language with none, as a diff, has neither. */
export const commentsOf = (language: LanguageName): Comments => COMMENTS.get(language) ?? {};
