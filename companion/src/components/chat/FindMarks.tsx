// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { createContext, useContext, type ComponentProps, type ReactNode } from 'react';
import { StyleSheet, Text } from 'react-native';

import type { FindMark } from '@/chat/chat-find';

/**
 * What the chat's find tells its rows (ChatView): the folds it opened to
 * show a match, which stay open until the user closes them, and the marks
 * of each text (chat-find's keys, `<item id>:<what>`).
 */
export type ChatFind = { opened: ReadonlySet<string>; marks: ReadonlyMap<string, FindMark[]> };

const NONE: ChatFind = { opened: new Set(), marks: new Map() };

export const ChatFindContext = createContext<ChatFind>(NONE);

/** True when the find opened the fold `id` (a tool, a group, a thinking line, a notice, a summary, a plan). */
export function useFindOpened(id: string): boolean {
  return useContext(ChatFindContext).opened.has(id);
}

/** The marks of the text `key`, if the find has any there. */
export function useFindMarks(key: string): FindMark[] | undefined {
  return useContext(ChatFindContext).marks.get(key);
}

/** `text` with its matches marked, the current one brighter. Goes inside a Text. */
export function Marked({ text, marks }: { text: string; marks?: readonly FindMark[] }): ReactNode {
  if (!marks || !marks.length) return text;
  const parts: ReactNode[] = [];
  let at = 0;
  marks.forEach((mark, i) => {
    if (mark.from < at || mark.to > text.length) return;
    if (mark.from > at) parts.push(text.slice(at, mark.from));
    parts.push(
      <Text key={i} style={mark.active ? styles.active : styles.match}>
        {text.slice(mark.from, mark.to)}
      </Text>,
    );
    at = mark.to;
  });
  if (at < text.length) parts.push(text.slice(at));
  return parts;
}

/** A text that marks its find matches: `markKey` names it (chat-find's keys). */
export function MarkedText({ markKey, text, ...props }: { markKey: string; text: string } & ComponentProps<typeof Text>) {
  const marks = useFindMarks(markKey);
  return (
    <Text {...props}>
      <Marked text={text} marks={marks} />
    </Text>
  );
}

const styles = StyleSheet.create({
  // The desktop's find colours: a match, and the current one.
  match: { backgroundColor: 'rgba(234,165,73,0.30)' },
  active: { backgroundColor: '#eaa549', color: '#171717' },
});
