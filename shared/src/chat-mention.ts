// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Adding a file to a chat: what is typed for it, in the desktop's window and in Axiboard Server.
//
// Shared with Axiboard Server: no DOM, no Node.

/** In single quotes, as a POSIX shell reads it. */
const quoted = (text: string): string => "'" + text.replace(/'/g, "'\\''") + "'";

/**
 * What to type into a chat for a file: an @-mention for Claude, the path for
 * Codex and OpenCode (OpenCode attaches a file only when it is picked from its
 * own @ popup; a typed or pasted @path stays text).
 */
function chatMentionFor(runtime: string | undefined, cwd: string | undefined, filePath: string): string {
  let ref = filePath;
  if (cwd && (filePath.startsWith(cwd + '/') || filePath.startsWith(cwd + '\\'))) ref = filePath.slice(cwd.length + 1);
  if (runtime === 'codex' || runtime === 'opencode') return (/\s/.test(ref) ? quoted(ref) : ref) + ' ';
  return (/\s/.test(ref) ? `@"${ref}"` : `@${ref}`) + ' ';
}

export { chatMentionFor };
