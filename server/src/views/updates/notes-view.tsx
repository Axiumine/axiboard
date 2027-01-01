// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › Updates › Release notes, read to the end in a page of their own.
import { releasePage } from '@axiboard/shared/update-text';
import type { ReactNode } from 'react';
import type { ViewProps } from '../../ui/contract';
import { useLoaded } from '../../ui/hooks';
import { MarkdownText, Message, Scroll, State, plainText } from '../../ui/kit';
import { readNotes } from './notes';

export function NotesView({ focused }: ViewProps): ReactNode {
  const read = useLoaded('updates:notes', (link) => readNotes(link, fetch));
  return (
    <State of={read}>
      {({ version, text }) => (
        <>
          <Message text={`Axiboard ${version} · ${releasePage(version)}`} />
          <Scroll focused={focused}>
            <MarkdownText content={plainText(text)} focused={focused} inline />
          </Scroll>
        </>
      )}
    </State>
  );
}
