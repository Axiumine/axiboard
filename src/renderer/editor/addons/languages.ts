// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The languages CodeMirror colours with a legacy mode only (Kotlin, Swift,
// Dart, Lua, Haskell …), together, loaded the first time a file of one of
// them is shown (editor/languages.mjs). The languages with a Lezer grammar of
// their own (PHP, C#, Ruby …) are bundles of one each (addons/lang-*.mjs).
import { LanguageSupport, StreamLanguage, type StreamParser } from '@codemirror/language';
import { kotlin, scala, dart, objectiveC } from '@codemirror/legacy-modes/mode/clike';
import { lua } from '@codemirror/legacy-modes/mode/lua';
import { swift } from '@codemirror/legacy-modes/mode/swift';
import { haskell } from '@codemirror/legacy-modes/mode/haskell';
import { oCaml, fSharp } from '@codemirror/legacy-modes/mode/mllike';
import { powerShell } from '@codemirror/legacy-modes/mode/powershell';
import { erlang } from '@codemirror/legacy-modes/mode/erlang';
import { julia } from '@codemirror/legacy-modes/mode/julia';
import { r } from '@codemirror/legacy-modes/mode/r';
import { groovy } from '@codemirror/legacy-modes/mode/groovy';
import { perl } from '@codemirror/legacy-modes/mode/perl';

const legacy = (mode: StreamParser<unknown>) => () => new LanguageSupport(StreamLanguage.define(mode));

/** Each language by the name editor/languages.mjs asks for. */
const LANGUAGES: Record<string, () => LanguageSupport> = {
  kotlin: legacy(kotlin),
  scala: legacy(scala),
  dart: legacy(dart),
  objectiveC: legacy(objectiveC),
  lua: legacy(lua),
  swift: legacy(swift),
  haskell: legacy(haskell),
  oCaml: legacy(oCaml),
  fSharp: legacy(fSharp),
  powerShell: legacy(powerShell),
  erlang: legacy(erlang),
  julia: legacy(julia),
  r: legacy(r),
  groovy: legacy(groovy),
  perl: legacy(perl),
};

const supports = new Map<string, LanguageSupport>();

/** The LanguageSupport of a language by its name, made once; null for an unknown name. */
function support(name: string): LanguageSupport | null {
  const make = LANGUAGES[name];
  if (!make) return null;
  const made = supports.get(name) ?? make();
  supports.set(name, made);
  return made;
}

/** The names of the languages this add-on has. */
const names = Object.keys(LANGUAGES);

export { support, names, LANGUAGES };
