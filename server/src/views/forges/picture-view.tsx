// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The pictures of a text, one at a time: [ and ] for the others, y copies its address.
import { useState, type ReactNode } from 'react';
import { useCopy } from '../../ui/clipboard';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { Message, Picture, plainText, State } from '../../ui/kit';
import type { Over } from './over';
import { loadPicture, type PictureRef } from './pictures';

const nameOf = ({ url, alt }: PictureRef): string => plainText(alt || url.slice(url.lastIndexOf('/') + 1));

function Shown({ picture, focused }: Readonly<{ picture: PictureRef; focused: boolean }>): ReactNode {
  const read = useLoaded(`picture ${picture.url}`, () => loadPicture(picture.url, picture.own));
  const copy = useCopy();
  useKeys(focused, [
    { key: 'y', label: 'copy address', run: () => copy(picture.url) },
    { key: 'r', label: 'read again', run: read.reload },
  ]);
  return (
    <>
      <Message text={plainText(picture.url)} />
      <State of={read}>{(base64) => <Picture base64={base64} name={nameOf(picture)} />}</State>
    </>
  );
}

function Pictures({ pictures, focused, onClose }: Readonly<{ pictures: readonly PictureRef[]; focused: boolean; onClose: () => void }>): ReactNode {
  const [at, setAt] = useState(0);
  const step = (by: number): void => setAt((was) => (was + by + pictures.length) % pictures.length);
  useKeys(focused, [
    ...(pictures.length > 1
      ? [
          { key: '[', label: 'previous', run: () => step(-1) },
          { key: ']', label: 'next', run: () => step(1) },
        ]
      : []),
    { key: 'escape', label: 'back', run: onClose },
  ]);
  return (
    <>
      <Message text={`Picture ${at + 1} of ${pictures.length}`} tone="accent" />
      {pictures.slice(at, at + 1).map((picture) => (
        <Shown key={picture.url} picture={picture} focused={focused} />
      ))}
    </>
  );
}

/** Answers how to show the pictures of a text over the page, or say there is none. */
export function usePictures(over: Over): (pictures: readonly PictureRef[]) => void {
  const { dialogs } = useShell();
  return (pictures) => {
    if (pictures.length) over.open((close, focused) => <Pictures pictures={pictures} focused={focused} onClose={close} />);
    else dialogs.notice('No picture here.');
  };
}
