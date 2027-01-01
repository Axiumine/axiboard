// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What will run or be sent, read before the yes: a text that scrolls, and two buttons of its own. It starts on No, and
// the yes is taken only once the end of the text was on screen.
import type { ScrollBoxRenderable } from '@opentui/core';
import { useRef, useState, type ReactNode } from 'react';
import { Button } from '../../ui/dialog-box';
import { useReadToEnd } from '../../ui/guards';
import { useKeys, useShell } from '../../ui/hooks';
import { Message, Scroll } from '../../ui/kit';

interface PreviewProps {
  readonly title: string;
  readonly text: string;
  /** The words of the button that says yes. */
  readonly yes: string;
  readonly focused: boolean;
  readonly onYes: () => void;
  readonly onNo: () => void;
}

export function Preview({ title, text, yes, focused, onYes, onNo }: PreviewProps): ReactNode {
  const { dialogs } = useShell();
  const box = useRef<ScrollBoxRenderable>(null);
  const read = useReadToEnd(box, text);
  const [onIt, setOnIt] = useState(false);
  const flip = (): void => setOnIt((was) => !was);
  const agree = (): void => {
    if (read) onYes();
    else dialogs.notice('Read to the end first: the arrows or page down.', 'error');
  };
  useKeys(focused, [
    { key: 'left', label: 'choose', run: flip },
    { key: 'right', label: 'choose', run: flip },
    { key: 'tab', run: flip },
    { key: 'return', label: 'confirm', run: () => (onIt ? agree() : onNo()) },
    { key: 'escape', label: 'back', run: onNo },
  ]);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={title} tone="accent" />
      <Scroll focused={focused} wrap box={box}>
        <text>{text}</text>
      </Scroll>
      <box flexDirection="row" flexShrink={0} paddingLeft={1}>
        <Button label={yes} focused={onIt} onPress={agree} />
        <Button label="No" focused={!onIt} onPress={onNo} />
      </box>
    </box>
  );
}
