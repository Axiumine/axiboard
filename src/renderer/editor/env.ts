// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// .env files (dotenv): their colours, by a legacy stream parser. Their syntax errors are shared with the terminal
// (shared/src/env-check.ts), which says what the format is.
import type { StreamParser, StringStream } from '@codemirror/language';
import { isEnvName } from '../../../shared/src/code-languages';
import { isBlank } from '../../../shared/src/env-check';

/**
 * The files read as dotenv: .env, .env.local, .env.production.local … A name
 * ending in a language's extension (.env.sh, .env.json) is that language's.
 * A file called <name>.env is found by its extension (languages.mjs).
 */
const ENV_FILE = { test: isEnvName };

// ── Colours ──────────────────────────────────────────────────────────

/** What the .env mode keeps from one token to the next. */
interface EnvState {
  quote: string | null;
  value: boolean;
  closed: boolean;
}

/** Before the value of a line: a comment, `export`, the name and its `=`. */
function nameToken(stream: StringStream, state: EnvState): string {
  if (stream.peek() === '#') {
    stream.skipToEnd();
    return 'comment';
  }
  if (stream.match(/^export(?=[ \t]+[^=\s])/)) return 'keyword';
  if (stream.match(/^[A-Za-z_][\w.-]*(?=[ \t]*=)/)) return 'def';
  if (stream.match(/^[A-Za-z_][\w.-]*[ \t]*$/)) return 'def'; // a name without a value
  if (stream.eat('=')) {
    state.value = true;
    return 'operator';
  }
  stream.skipToEnd();
  return 'invalid';
}

/** A legacy mode (StreamLanguage) for .env files. */
const envMode: StreamParser<EnvState> = {
  name: 'env',
  startState: () => ({ quote: null, value: false, closed: false }),
  languageData: { commentTokens: { line: '#' } },
  token(stream: StringStream, state: EnvState) {
    if (state.quote) return quotedToken(stream, state);
    if (stream.sol()) {
      state.value = false;
      state.closed = false;
    }
    if (stream.eatSpace()) return null;
    return state.value ? valueToken(stream, state) : nameToken(stream, state);
  },
};

/** After a line's `=`: a comment, a quoted value, a ${…} or plain text. */
function valueToken(stream: StringStream, state: EnvState): string {
  // After the closing quote only a comment may follow.
  if (state.closed) {
    const comment = stream.peek() === '#';
    stream.skipToEnd();
    return comment ? 'comment' : 'invalid';
  }
  const ch = stream.peek();
  if (ch === '#' && isBlank(stream.string.charAt(stream.pos - 1))) {
    stream.skipToEnd();
    return 'comment';
  }
  if (ch === '"' || ch === "'" || ch === '`') {
    stream.next();
    state.quote = ch;
    return quotedToken(stream, state);
  }
  if (stream.match(/^\$\{[^}]*}?/) || stream.match(/^\$[A-Za-z_]\w*/)) return 'variable-2';
  return plainToken(stream);
}

/** A plain value runs to the end of the line, or to a " #" that starts a comment. */
function plainToken(stream: StringStream): string {
  while (!stream.eol()) {
    const c = stream.peek();
    if (c === '$') break;
    if (isBlank(c) && stream.match(/^[ \t]+#/, false)) break;
    stream.next();
  }
  if (stream.pos === stream.start) stream.next();
  return 'string';
}

/** A ${…}, a $NAME or an escape of a double quoted value, where one begins here. */
function doubleQuotedPart(stream: StringStream): string | null {
  if (stream.match(/^\$\{[^}"]*}?/) || stream.match(/^\$[A-Za-z_]\w*/)) return 'variable-2';
  return stream.match(/^\\./) ? 'string-2' : null;
}

/** The inside of a quoted value, up to the closing quote (which may be on a later line). */
function quotedToken(stream: StringStream, state: EnvState): string {
  const quote = state.quote;
  if (quote === '"') {
    const part = doubleQuotedPart(stream);
    if (part) return part;
  }
  while (!stream.eol()) {
    const c = stream.peek();
    if (c !== undefined && c === quote) {
      stream.next();
      state.quote = null;
      state.closed = true;
      return 'string';
    }
    // The text before an escape or a ${…} is a token of its own.
    if (quote === '"' && (c === '$' || c === '\\') && stream.pos > stream.start) return 'string';
    stream.next();
  }
  return 'string';
}

export { envDiagnostics } from '../../../shared/src/env-check';
export { ENV_FILE, envMode };
