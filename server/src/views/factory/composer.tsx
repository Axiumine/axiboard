// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Writing what a job is told, in place of its page: what it asks above, the words below, as the desktop's box. What is
// written is kept as a draft until the computer took it: escape keeps it, and a refusal is said with the words still
// there, or in a notice where the box was left while they were sent.
import type { ScrollBoxRenderable } from '@opentui/core';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useDraft } from '../../ui/drafts';
import { messageOf, useHoldsEscape, useKeys, useShell } from '../../ui/hooks';
import { Message, plainText, TextField } from '../../ui/kit';
import { Scroll } from '../../ui/scroll';
import { StyledLines } from '../../ui/styled-lines';

interface ComposerProps {
  /** Under what the words are kept. */
  readonly draftKey: string;
  readonly title: string;
  /** What is answered: the question, or the spec to change. '' for none. */
  readonly asked: string;
  readonly help: string;
  /** The words of the button that sends. */
  readonly submit: string;
  readonly focused: boolean;
  readonly send: (text: string) => Promise<unknown>;
  readonly onClose: () => void;
}

/** False once the box was left: what the computer answers then is not this box's. */
function useThere() {
  const there = useRef(true);
  useEffect(() => {
    there.current = true;
    return () => {
      there.current = false;
    };
  }, []);
  return there;
}

function useSending({ draftKey, send, onClose }: ComposerProps) {
  const { dialogs } = useShell();
  const [text, write, clear] = useDraft(draftKey);
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const busy = useRef(false);
  const there = useThere();
  const refuse = (why: string): void => {
    if (there.current) setError(why);
    else dialogs.notice(`${why} — your words are kept`, 'error');
  };
  const submit = async (): Promise<void> => {
    // As the desktop's box: the words without the blanks around them.
    const words = text.trim();
    if (busy.current || !words) return;
    busy.current = true;
    setSending(true);
    setError('');
    try {
      await send(words);
      clear();
      // A box opened since stays.
      if (there.current) onClose();
    } catch (refused) {
      refuse(messageOf(refused));
    }
    busy.current = false;
    setSending(false);
  };
  return { text, write, error, sending, submit };
}

export function Composer(props: ComposerProps): ReactNode {
  const { title, asked, help, submit, focused, onClose } = props;
  const words = useSending(props);
  const box = useRef<ScrollBoxRenderable>(null);
  const page = (by: number) => (): void => box.current?.scrollBy(by, 'viewport');
  useHoldsEscape(focused);
  useKeys(focused, [
    { key: 'ctrl+s', label: submit.toLowerCase(), run: () => void words.submit() },
    { key: 'escape', label: 'keep the draft', run: onClose },
    { key: 'pageup', run: page(-0.9) },
    { key: 'pagedown', run: page(0.9) },
  ]);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={plainText(title)} tone="accent" />
      <Scroll focused={false} wrap box={box}>
        <StyledLines
          lines={plainText(asked)
            .split('\n')
            .map((text) => ({ text }))}
        />
      </Scroll>
      <box flexDirection="row" flexShrink={0} paddingRight={1}>
        <TextField value={words.text} onChange={words.write} focused={focused} multiline />
      </box>
      {help ? <Message text={help} /> : null}
      {words.error ? <Message text={plainText(words.error)} tone="danger" /> : null}
      <Message text={words.sending ? 'Sending…' : `ctrl+s ${submit.toLowerCase()} · esc keeps the draft`} />
    </box>
  );
}
