// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The licence of the app and of the software in it: the documents on the left, the chosen one's text beside them.
import { useMemo, useState, type ReactNode } from 'react';
import type { Choice, ViewProps } from '../../ui/contract';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { List, Message, Scroll, Split, State, useTheme, type ListRow } from '../../ui/kit';
import { LICENCES_INTRO, licenceChoices, licenceDocuments, licenceText, type LicenceDocuments } from './about';

interface DocumentTextProps {
  readonly documents: LicenceDocuments;
  readonly id: string | null;
  readonly focused: boolean;
}

function DocumentText({ documents, id, focused }: DocumentTextProps): ReactNode {
  const theme = useTheme();
  const read = useLoaded(`licence:${id ?? ''}`, (): Promise<string> => (id === null ? Promise.resolve('') : licenceText(documents, id)));
  if (id === null) return <Message text="Open a document to read it" />;
  return (
    <State of={read}>
      {(text) => (
        <Scroll focused={focused}>
          <text fg={theme.text} flexShrink={0}>
            {text}
          </text>
        </Scroll>
      )}
    </State>
  );
}

const listRow = (choice: Choice): ListRow => (choice.disabled ? { title: choice.title, detail: 'not in this copy', tone: 'muted' } : { title: choice.title });

export function LicencesView({ focused }: ViewProps): ReactNode {
  const { link } = useShell();
  const documents = useMemo(() => licenceDocuments(link), [link]);
  const list = useLoaded('licences', async () => licenceChoices(await documents.list()));
  const [open, setOpen] = useState<string | null>(null);
  const [side, setSide] = useState<'left' | 'right'>('left');
  const show = (choice: Choice): void => {
    if (choice.disabled) return;
    setOpen(choice.id);
    setSide('right');
  };
  useKeys(focused && side === 'right', [{ key: 'escape', label: 'list', run: () => setSide('left') }]);
  const choices = <State of={list}>{(items) => <List items={items} keyOf={(one) => one.id} row={listRow} focused={focused && side === 'left'} onOpen={show} empty="No documents" />}</State>;
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} minHeight={1}>
      <Message text={LICENCES_INTRO} />
      <Split side={side} onSide={setSide} left={choices} right={<DocumentText documents={documents} id={open} focused={focused && side === 'right'} />} />
    </box>
  );
}
