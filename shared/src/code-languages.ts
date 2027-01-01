// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The languages Axiboard's editors know, and how a file finds its own: by its name, then its extension. The desktop adds
// the colours of each (src/renderer/editor/languages.ts), the terminal its own (server/src/views/files). No DOM, no Node.

/** `.env` alone, or followed by dots and words. */
const ENV_NAME = /^\.env$|^\.env\.[\w.-]*[\w-]$/i;
/** The endings that make such a name a file of that language (.env.sh is a script). */
const OTHER_LANGUAGES: ReadonlySet<string> = new Set(['sh', 'bash', 'zsh', 'js', 'mjs', 'cjs', 'ts', 'mts', 'cts', 'json', 'jsonc', 'yaml', 'yml', 'toml', 'md', 'py', 'rb', 'php', 'xml', 'html', 'htm']);

/** Whether the name is a dotenv file's. */
function isEnvName(name: string): boolean {
  return ENV_NAME.test(name) && !name.includes('..') && !OTHER_LANGUAGES.has(name.slice(name.lastIndexOf('.') + 1).toLowerCase());
}

/** What a file of a language is known by. */
interface LanguageData<Name extends string = string> {
  name: Name;
  alias?: string[];
  extensions: string[];
  filename?: Pick<RegExp, 'test'>;
}

const of = <Name extends string>(name: Name, extensions: string[], more: { alias?: string[]; filename?: Pick<RegExp, 'test'> } = {}): LanguageData<Name> => ({ name, extensions, ...more });

const LANGUAGE_DATA = [
  of('JavaScript', ['js', 'mjs', 'cjs'], { alias: ['js', 'ecmascript', 'node'] }),
  of('JSX', ['jsx']),
  of('TypeScript', ['ts', 'mts', 'cts'], { alias: ['ts'] }),
  of('TSX', ['tsx']),
  of('Python', ['py'], { alias: ['py'] }),
  of('JSON', ['json'], { alias: ['jsonc', 'json5'] }),
  of('HTML', ['html', 'htm'], { alias: ['htm'] }),
  of('CSS', ['css']),
  of('Rust', ['rs'], { alias: ['rs'] }),
  of('Go', ['go'], { alias: ['golang'] }),
  of('Java', ['java']),
  of('XML', ['xml', 'svg'], { alias: ['svg'] }),
  of('YAML', ['yaml', 'yml'], { alias: ['yml'] }),
  of('SQL', ['sql']),
  of('C++', ['c', 'cpp', 'cc', 'h', 'hpp'], { alias: ['c', 'cpp', 'cc', 'h', 'hpp'] }),
  of('PHP', ['php', 'phtml']),
  of('C#', ['cs', 'csx'], { alias: ['csharp', 'cs'] }),
  of('Ruby', ['rb', 'rake', 'gemspec', 'ru'], { alias: ['rb'], filename: /^(Gemfile|Rakefile)$/ }),
  of('SCSS', ['scss']),
  of('Sass', ['sass']),
  of('Less', ['less']),
  of('Vue', ['vue']),
  of('Svelte', ['svelte']),
  of('Liquid', ['liquid']),
  of('Jinja', ['jinja', 'jinja2', 'j2'], { alias: ['j2', 'jinja2'] }),
  of('Elixir', ['ex', 'exs'], { alias: ['ex'] }),
  of('Terraform', ['tf', 'tfvars', 'hcl'], { alias: ['hcl', 'tf'] }),
  of('Zig', ['zig', 'zon']),
  of('Kotlin', ['kt', 'kts'], { alias: ['kt'] }),
  of('Scala', ['scala', 'sc', 'sbt']),
  of('Dart', ['dart']),
  of('Objective-C', ['m', 'mm'], { alias: ['objc'] }),
  of('Lua', ['lua']),
  of('Swift', ['swift']),
  of('Haskell', ['hs', 'lhs'], { alias: ['hs'] }),
  of('OCaml', ['ml', 'mli'], { alias: ['ml'] }),
  of('F#', ['fs', 'fsi', 'fsx'], { alias: ['fsharp'] }),
  of('PowerShell', ['ps1', 'psm1'], { alias: ['ps1', 'pwsh'] }),
  of('Erlang', ['erl', 'hrl'], { alias: ['erl'] }),
  of('Julia', ['jl'], { alias: ['jl'] }),
  of('R', ['r']),
  of('Groovy', ['groovy', 'gradle'], { alias: ['gradle'] }),
  of('Perl', ['pl', 'pm'], { alias: ['pl'] }),
  of('Shell', ['sh', 'bash', 'zsh'], { alias: ['sh', 'bash', 'zsh', 'console', 'shellscript'] }),
  of('Diff', ['diff', 'patch'], { alias: ['patch'] }),
  of('TOML', ['toml']),
  of('Dockerfile', [], { alias: ['docker'], filename: /^Dockerfile$/ }),
  // Dotenv files (a file of that name, or <name>.env).
  of('Env', ['env'], { alias: ['dotenv', 'env'], filename: { test: isEnvName } }),
  // The Node Knowledge tab's Query view (codebase-memory-mcp's query_graph).
  of('Cypher', ['cypher', 'cyp'], { alias: ['cql'] }),
  of('Markdown', ['md', 'mdx', 'markdown'], { alias: ['md'] }),
];

type LanguageName = (typeof LANGUAGE_DATA)[number]['name'];

/** The entry for a file, by its name, then its extension; null when it is none of them. */
function findLanguage<L extends { extensions: string[]; filename?: Pick<RegExp, 'test'> }>(languages: readonly L[], filename?: string | null): L | null {
  const base = (filename || '').replace(/^[^]*[\\/]/, '');
  const ext = base.includes('.') ? base.slice(base.lastIndexOf('.') + 1).toLowerCase() : '';
  return languages.find((l) => l.filename && l.filename.test(base)) || languages.find((l) => l.extensions.includes(ext)) || null;
}

/** The name of the language a file opens in: Markdown for one Axiboard does not know. */
function fileLanguage(filename?: string | null): LanguageName {
  return findLanguage(LANGUAGE_DATA, filename)?.name ?? 'Markdown';
}

export type { LanguageName };
export { LANGUAGE_DATA, isEnvName, findLanguage, fileLanguage };
