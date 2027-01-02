// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What will run or be sent, read before the yes: a text that scrolls, and two buttons of its own. It starts on No, and
// the yes is taken only once the end of the text was on screen. By the keys it is never one: moving to it prepares it,
// and Enter gives it (ui/prepared.tsx).
import { useState, type ReactNode } from 'react';
import { Button } from '../../ui/dialog-box';
import { useKeys } from '../../ui/hooks';
import { Message } from '../../ui/kit';
import { Prepared, usePrepared } from '../../ui/prepared';
import { ReadText, useReading } from '../../ui/read-text';

interface PreviewProps {
  readonly title: string;
  readonly text: string;
  /** The words of the button that says yes. */
  readonly yes: string;
  readonly focused: boolean;
  readonly onYes: () => void;
  readonly onNo: () => void;
  /** Its lines that are set in go on set in, as those of a file shown in a page (ui/read-text.tsx). */
  readonly setIn?: boolean;
}

export function Preview({ title, text, yes, focused, onYes, onNo, setIn }: PreviewProps): ReactNode {
  const reading = useReading(text);
  const prepared = usePrepared(`${title}\n${text}`, focused, reading.shown);
  // On Yes with nothing prepared: the end of the text was not seen yet.
  const [onIt, setOnIt] = useState(false);
  const prepare = (): void => {
    // Any other key goes back to No.
    setOnIt(false);
    prepared.prepare(`${yes}?`, onYes);
  };
  const flip = (): void => {
    if (!onIt && reading.seen()) prepare();
    else setOnIt((was) => !was);
  };
  useKeys(focused, [
    { key: 'left', label: 'choose', run: flip },
    { key: 'right', label: 'choose', run: flip },
    { key: 'tab', run: flip },
    { key: 'return', label: 'confirm', run: () => (onIt ? reading.whenRead(prepare) : onNo()) },
    { key: 'escape', label: 'back', run: onNo },
  ]);
  const chosen = onIt || prepared.asks !== null;
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={title} tone="accent" />
      <ReadText text={text} reading={reading} focused={focused} setIn={setIn} />
      <box flexDirection="row" flexShrink={0} paddingLeft={1}>
        <Button label={yes} focused={chosen} onPress={() => reading.whenRead(onYes)} />
        <Button label="No" focused={!chosen} onPress={onNo} />
      </box>
      <Prepared yes={prepared} />
    </box>
  );
}
