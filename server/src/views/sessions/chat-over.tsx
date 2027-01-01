// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What opens over the conversation and takes its place: pictures one at a time, a text to read, the change a tool made,
// an interface the agent showed. Escape goes back to the conversation.
import type { ChatImage } from '@axiboard/shared/chat/transcript';
import type { ReactNode } from 'react';
import { useCopy } from '../../ui/clipboard';
import { DiffView } from '../../ui/diff-view';
import { escapeIsHeld, useKeys } from '../../ui/hooks';
import { MarkdownText } from '../../ui/markdown-text';
import { Picture } from '../../ui/picture';
import { Message } from '../../ui/state';
import { UiView } from './ui-view';

export type Over = { readonly kind: 'images'; readonly images: readonly ChatImage[]; readonly at: number } | { readonly kind: 'text'; readonly title: string; readonly text: string } | { readonly kind: 'diff'; readonly path: string; readonly diff: string } | { readonly kind: 'ui'; readonly source: string };

interface Place {
  readonly focused: boolean;
  readonly show: (over: Over | null) => void;
}

type Of<K extends Over['kind']> = Place & { readonly over: Extract<Over, { kind: K }> };

const base64Of = (address: string): string => address.slice(address.indexOf(',') + 1);

function Images({ over, focused, show }: Of<'images'>): ReactNode {
  const count = over.images.length;
  const step = (by: number): void => show({ ...over, at: (over.at + by + count) % count });
  useKeys(focused, [
    { key: 'left', label: 'previous', run: () => step(-1) },
    { key: 'right', label: 'next', run: () => step(1) },
    { key: 'escape', label: 'back', run: () => show(null) },
  ]);
  return over.images.slice(over.at, over.at + 1).map((image) => <Picture key={over.at} base64={base64Of(image.uri)} name={`Image ${over.at + 1} of ${count}`} />);
}

function Text({ over, focused, show }: Of<'text'>): ReactNode {
  const copy = useCopy();
  useKeys(focused, [
    { key: 'y', label: 'copy', run: () => copy(over.text) },
    { key: 'escape', label: 'back', run: () => show(null) },
  ]);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={over.title} tone="accent" />
      <MarkdownText content={over.text} focused={focused} />
    </box>
  );
}

function Change({ over, focused, show }: Of<'diff'>): ReactNode {
  useKeys(focused, [
    {
      key: 'escape',
      label: 'back',
      run: () => {
        // While its find is open, Escape is the diff's.
        if (!escapeIsHeld()) show(null);
      },
    },
  ]);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={over.path} tone="accent" />
      <DiffView diff={over.diff} path={over.path} focused={focused} />
    </box>
  );
}

export function OverView({ over, sessionId, focused, show }: Place & Readonly<{ over: Over; sessionId: string }>): ReactNode {
  if (over.kind === 'images') return <Images over={over} focused={focused} show={show} />;
  if (over.kind === 'text') return <Text over={over} focused={focused} show={show} />;
  if (over.kind === 'diff') return <Change over={over} focused={focused} show={show} />;
  return <UiView source={over.source} sessionId={sessionId} focused={focused} close={() => show(null)} />;
}
