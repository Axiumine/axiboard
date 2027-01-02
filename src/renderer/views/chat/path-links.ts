// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Files named in a message's running text (`src/app.ts:12`, `ChatView.tsx`),
// as links once the computer has found them, as the phone does it
// (companion ChatMarkdown.tsx): a name that is no file, such as `Node.js`,
// stays text. What the computer said is kept for a minute, so a chat drawn
// again does not read the disk again.
import { useEffect, useMemo, useState } from 'react';
import { isDocumentName, looksLikePath, pathsInText, stripLocation } from '../../../../shared/src/chat/file-refs';
import { unescapeHtml } from './code-blocks';
import { fileContextOf } from './session-source';

type Context = ReturnType<typeof fileContextOf>;

const KNOWN_MS = 60_000;
const KNOWN_MAX = 500;
/** As many as resolve-terminal-files takes in one call. */
const AT_ONCE = 32;

interface Answer {
  at: number;
  found: boolean;
  asked: Promise<unknown>;
}
const answers = new Map<string, Answer>();

/** A tag (a `>` in a quoted attribute is part of it), or an entity that no path holds. */
// eslint-disable-next-line security/detect-unsafe-regex, sonarjs/super-linear-regex, sonarjs/regex-complexity -- the alternatives in the repeat start with different characters, so there is nothing to backtrack over.
const BETWEEN_TEXT = /(<(?:[^>"']|"[^"]*"|'[^']*')*>|&(?:quot|#39|lt|gt|nbsp);)/;
/** What is a link already, or code. */
const SKIPPED = /^<(\/?)(?:a|code|pre|button)(?=[\s/>])/i;

const keyOf = (context: Context, path: string): string => JSON.stringify([context, stripLocation(path)]);

/** The HTML with every stretch of running text passed through `change`: not tags, links or code. */
function mapText(html: string, change: (text: string) => string): string {
  let inside = 0;
  const parts = html.split(BETWEEN_TEXT);
  return parts
    .map((part, at) => {
      if (at % 2) {
        const tag = SKIPPED.exec(part);
        if (tag) inside += tag[1] ? -1 : 1;
        return part;
      }
      if (inside > 0) return part;
      // A document's name between quotes is one name, blanks and all: it is read with its quotes, then given back without.
      const quoted = parts[at - 1] === '&quot;' && parts[at + 1] === '&quot;' && isDocumentName(part);
      return quoted ? change(`"${part}"`).slice(1, -1) : change(part);
    })
    .join('');
}

/** The HTML with `code` that names a file marked as a path to click. */
export function markCodePaths(html: string): string {
  // eslint-disable-next-line security/detect-unsafe-regex -- linear: the blanks can only be followed by "<code>", and the code holds no "<"
  return html.replace(/(<pre>\s*)?<code>([^<]*)<\/code>/g, (whole, pre: string | undefined, inner: string) => {
    if (pre) return whole;
    return looksLikePath(unescapeHtml(inner).trim()) ? `<code class="chat-path" data-path="${inner.trim()}">${inner}</code>` : whole;
  });
}

/** The paths a message's running text names. */
export function textPaths(html: string): string[] {
  const found = new Set<string>();
  mapText(html, (text) => {
    for (const part of pathsInText(text)) if (typeof part !== 'string') found.add(part.path);
    return text;
  });
  return [...found];
}

/** The HTML with the paths of `known` as links, clicked as a path in `code` is. A path holds nothing HTML would read. */
export function linkPaths(html: string, known: ReadonlySet<string>): string {
  if (!known.size) return html;
  return mapText(html, (text) =>
    pathsInText(text)
      .map((part) => {
        if (typeof part === 'string') return part;
        return known.has(part.path) ? `<span class="chat-path" data-path="${part.path}">${part.path}</span>` : part.path;
      })
      .join(''),
  );
}

/** One call to the computer for up to AT_ONCE paths; what it cannot say is not found. */
function ask(paths: string[], context: Context): void {
  const asked = Promise.resolve()
    .then(() => window.api.resolveTerminalFiles(paths.map(stripLocation), context))
    .catch(() => null)
    .then((targets) => {
      paths.forEach((path, i) => {
        const answer = answers.get(keyOf(context, path));
        if (answer) answer.found = !!targets?.[i];
      });
    });
  const at = Date.now();
  for (const path of paths) {
    const key = keyOf(context, path);
    answers.set(key, { at, asked, found: !!answers.get(key)?.found });
  }
}

/** Asks about the paths not asked about lately; resolves once every one of them has its answer. */
export function findPaths(paths: string[], context: Context): Promise<unknown> {
  const stale = paths.filter((path) => Date.now() - (answers.get(keyOf(context, path))?.at ?? -KNOWN_MS) >= KNOWN_MS);
  for (let i = 0; i < stale.length; i += AT_ONCE) ask(stale.slice(i, i + AT_ONCE), context);
  const all = Promise.all(
    paths.map(async (path) => {
      await answers.get(keyOf(context, path))?.asked;
    }),
  );
  for (const key of [...answers.keys()].slice(0, -KNOWN_MAX)) answers.delete(key);
  return all;
}

/** The message's HTML with the files its text names as links, those the computer finds for the session. */
export function usePathLinks(html: string, sessionId: string | null): string {
  const [round, setRound] = useState(0);
  const paths = useMemo(() => (sessionId ? textPaths(html) : []), [html, sessionId]);
  useEffect(() => {
    if (!sessionId || !paths.length) return undefined;
    let drawn = true;
    void findPaths(paths, fileContextOf(sessionId)).then(() => {
      if (drawn) setRound((n) => n + 1);
    });
    return () => {
      drawn = false;
    };
  }, [paths, sessionId]);
  return useMemo(() => {
    if (!sessionId || !paths.length) return { html, round };
    const context = fileContextOf(sessionId);
    return { html: linkPaths(html, new Set(paths.filter((path) => answers.get(keyOf(context, path))?.found))), round };
  }, [html, paths, sessionId, round]).html;
}
