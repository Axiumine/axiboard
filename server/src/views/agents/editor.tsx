// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A long text of an agent, written in the whole view: ctrl+s saves it, escape leaves it. What was saved elsewhere while
// it was written is said, and what was not typed into follows it.
import type { TextareaRenderable } from '@opentui/core';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { present } from '../../../../src/common/present';
import type { KeyBinding } from '../../ui/contract';
import { useKeys, useMayLeave, useShell, useTyping, useUnsaved } from '../../ui/hooks';
import { Message, useTheme } from '../../ui/kit';
import { editableText } from '../../ui/plain-text';
import { showText } from '../../ui/text-keys';

/** A text not saved, and the saved one it was begun on. */
export interface Typed {
  readonly text: string;
  readonly base: string;
}

/** Where what is not saved is kept for another time. */
export interface EditorDraft {
  /** What was left the last time; null for nothing. */
  readonly left: Typed | null;
  /** null drops it. */
  readonly keep: (typed: Typed | null) => void;
}

export interface EditorProps {
  readonly title: string;
  /** The text as it is saved now. */
  readonly initial: string;
  readonly focused: boolean;
  /** True when it was saved: the editor then closes. */
  readonly save: (text: string) => Promise<boolean>;
  readonly close: () => void;
  /** Keeps the text as a proposal instead of saving it: ctrl+t, once it differs. True closes the editor. */
  readonly tryFirst?: (text: string) => Promise<boolean>;
  readonly draft?: EditorDraft;
}

const STALE = 'The saved instructions changed after you began: Save replaces them with yours, Discard shows them.';

/** What is typed, over the saved text it was begun on. */
function useText(initial: string, left: Typed | null) {
  const saved = editableText(initial);
  const [base, setBase] = useState(left ? left.base : saved);
  const [text, setText] = useState(left ? left.text : saved);
  // Nothing typed yet: what was saved elsewhere meanwhile is what is edited.
  if (base !== saved && text === base) {
    setBase(saved);
    setText(saved);
  }
  const dirty = text !== base && text !== saved;
  return { base, text, setText, dirty, stale: dirty && base !== saved };
}

/** Keeps what differs from what is saved; answers how to drop it. */
function useKept(draft: EditorDraft | undefined, { text, base, dirty }: Typed & { readonly dirty: boolean }): () => void {
  const keep = useRef(draft?.keep);
  keep.current = draft?.keep;
  useEffect(() => {
    keep.current?.(dirty ? { text, base } : null);
  }, [text, base, dirty]);
  return () => keep.current?.(null);
}

export function Editor({ title, initial, focused, save, close, tryFirst, draft }: EditorProps): ReactNode {
  const theme = useTheme();
  const { keysFree } = useShell();
  const live = focused && keysFree;
  const area = useRef<TextareaRenderable>(null);
  const { base, text, setText, dirty, stale } = useText(initial, draft?.left ?? null);
  const saved = useUnsaved(dirty ? title.toLowerCase() : null);
  const drop = useKept(draft, { text, base, dirty });
  const opened = useRef(text);
  // The textarea keeps its own text: one that follows what was saved is put in it.
  const followed = useRef(base);
  useEffect(() => {
    if (followed.current === base) return;
    followed.current = base;
    showText(present(area.current, 'the text area'), base);
  }, [base]);
  const mayLeave = useMayLeave();
  useTyping(live);
  const leave = (): void => {
    drop();
    close();
  };
  const keep = async (work: (written: string) => Promise<boolean>): Promise<void> => {
    if (!(await work(text))) return;
    saved();
    leave();
  };
  const attempt: KeyBinding[] = tryFirst && dirty ? [{ key: 'ctrl+t', label: 'try it first', run: () => void keep(tryFirst) }] : [];
  useKeys(focused, [{ key: 'ctrl+s', label: 'save', run: () => void keep(save) }, ...attempt, { key: 'escape', label: 'cancel', run: () => mayLeave(leave) }]);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={`${title} · ${text.length} characters`} tone="accent" />
      {stale ? <Message text={STALE} tone="warning" /> : null}
      <textarea ref={area} selectionOccupancy="boundary" initialValue={opened.current} focused={live} flexGrow={1} textColor={theme.text} focusedTextColor={theme.text} backgroundColor={theme.surface} focusedBackgroundColor={theme.surface} onContentChange={() => setText(String(area.current?.plainText))} />
    </box>
  );
}
