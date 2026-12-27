// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The code blocks of a message's HTML: each gets a head with its language and a
// place for Copy, and its code the colours of the editors (cmHighlightLines).
// It works on the sanitized HTML: the code is text there, and what replaces it
// is the highlighter's escaped text.
import { pageEditor } from '../../app/page-vendors';

/** A longer block stays plain: parsing it would hold the Chat up. */
const MAX_COLOURED = 30_000;

// The names a block is written with that are not an extension the editors know.
const EXTENSIONS = new Map(
  Object.entries({
    javascript: 'js',
    ecmascript: 'js',
    node: 'js',
    typescript: 'ts',
    python: 'py',
    rust: 'rs',
    golang: 'go',
    'c++': 'cpp',
    csharp: 'cs',
    'c#': 'cs',
    ruby: 'rb',
    elixir: 'ex',
    terraform: 'tf',
    kotlin: 'kt',
    'objective-c': 'm',
    objc: 'm',
    haskell: 'hs',
    ocaml: 'ml',
    'f#': 'fs',
    fsharp: 'fs',
    powershell: 'ps1',
    pwsh: 'ps1',
    erlang: 'erl',
    julia: 'jl',
    perl: 'pl',
    shell: 'sh',
    shellscript: 'sh',
    console: 'sh',
    dotenv: 'env',
    cql: 'cyp',
    jsonc: 'json',
    json5: 'json',
  }),
);

/** A file name whose language is the block's: what the highlighter asks for. */
export function codeFileName(language: string): string {
  const name = language.toLowerCase();
  if (name === 'dockerfile' || name === 'docker') return 'Dockerfile';
  return `block.${EXTENSIONS.get(name) ?? name}`;
}

export const unescapeHtml = (text: string) =>
  text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, '\u00a0')
    .replace(/&amp;/g, '&');

/** What hears of a language still being loaded: the load, true once it colours. */
export type Waits = (load: Promise<boolean>) => void;

/** The block's code in colour; as it is when it has a link, is too long or its language is not known (yet). */
function coloured(body: string, language: string, waits: Waits | undefined): string {
  if (!language || body.includes('<') || body.length > MAX_COLOURED) return body;
  return pageEditor()?.cmHighlightLines?.(unescapeHtml(body), codeFileName(language), waits)?.join('\n') ?? body;
}

// A block as marked writes it: text, and the generative UI links chatHtml made.
const BLOCK = /<pre><code( class="[^"]*"|)>([\s\S]*?)<\/code><\/pre>/g;

/** `html` with a head on each code block, and its code in colour when `colours` is on. */
export function withCodeBlocks(html: string, colours: boolean, waits?: Waits): string {
  return html.replace(BLOCK, (_whole, attribute: string, body: string) => {
    // Only the characters of a language's name: it is written as text in the head.
    const language = /["\s]language-([\w+#.-]+)["\s]/.exec(attribute)?.[1] ?? '';
    const head = `<div class="chat-code-head"><span class="chat-code-lang">${language || 'code'}</span><span class="chat-code-copy"></span></div>`;
    return `<div class="chat-code">${head}<pre><code${attribute}>${colours ? coloured(body, language, waits) : body}</code></pre></div>`;
  });
}
